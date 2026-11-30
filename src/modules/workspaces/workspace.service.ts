
import mongoose, { Types } from "mongoose";

import { connectDB } from "@/lib/mongodb/connection";
import { createDefaultCategories } from "@/modules/categories/category.defaults";

import { WorkspaceModel } from "./workspace.model";
import { MembershipModel } from "./membership.model";

import { InvitationModel } from "./invitation.model";

interface CreateSharedWorkspaceInput {
  name: string;
  userId: string;
  defaultCurrency?: string;
  timezone?: string;
}

interface UpdateWorkspaceInput {
  name?: string;
  defaultCurrency?: string;
  settings?: {
    timezone?: string;
    allowMemberInvites?: boolean;
  };
}

function validateObjectId(id: string, field: string) {
  if (!Types.ObjectId.isValid(id)) {
    throw new Error(`INVALID_${field.toUpperCase()}_ID`);
  }

  return new Types.ObjectId(id);
}

function validateTimezone(timezone: string) {
  try {
    new Intl.DateTimeFormat("en-US", {
      timeZone: timezone,
    });
  } catch {
    throw new Error("INVALID_WORKSPACE_TIMEZONE");
  }

  return timezone;
}

/**
 * Crear workspace compartido, membresía OWNER
 * y categorías predeterminadas en una transacción.
 */
export async function createSharedWorkspace(
  input: CreateSharedWorkspaceInput
) {
  await connectDB();

  const userId = validateObjectId(input.userId, "user");

  const name = input.name.trim();

  if (name.length < 2 || name.length > 100) {
    throw new Error("INVALID_WORKSPACE_NAME");
  }

  const defaultCurrency = (
    input.defaultCurrency ?? "COP"
  ).toUpperCase();

  if (!/^[A-Z]{3}$/.test(defaultCurrency)) {
    throw new Error("INVALID_WORKSPACE_CURRENCY");
  }

  const timezone = validateTimezone(
    input.timezone ?? "America/Bogota"
  );

  const session = await mongoose.startSession();

  let createdWorkspaceId: string | null = null;

  try {
    await session.withTransaction(async () => {
      const [workspace] = await WorkspaceModel.create(
        [
          {
            name,
            type: "shared",
            defaultCurrency,
            settings: {
              timezone,
              allowMemberInvites: false,
            },
            createdBy: userId,
          },
        ],
        { session }
      );

      await MembershipModel.create(
        [
          {
            workspaceId: workspace._id,
            userId,
            role: "OWNER",
            status: "active",
            joinedAt: new Date(),
          },
        ],
        { session }
      );

      await createDefaultCategories({
        workspaceId: workspace._id,
        userId,
        session,
      });

      createdWorkspaceId = workspace._id.toString();
    });

    if (!createdWorkspaceId) {
      throw new Error("WORKSPACE_CREATION_FAILED");
    }

    const workspace = await WorkspaceModel.findById(
      createdWorkspaceId
    ).lean();

    if (!workspace) {
      throw new Error("WORKSPACE_NOT_FOUND_AFTER_CREATION");
    }

    return workspace;
  } finally {
    await session.endSession();
  }
}

/**
 * Obtener todos los workspaces activos
 * a los que pertenece un usuario.
 */
export async function getUserWorkspaces(userId: string) {
  await connectDB();

  const userObjectId = validateObjectId(userId, "user");

  const memberships = await MembershipModel.find({
    userId: userObjectId,
    status: "active",
  })
    .select("workspaceId role joinedAt createdAt")
    .sort({ createdAt: 1 })
    .lean();

  if (memberships.length === 0) {
    return [];
  }

  const workspaceIds = memberships.map(
    (membership) => membership.workspaceId
  );

  const workspaces = await WorkspaceModel.find({
    _id: { $in: workspaceIds },
    deletedAt: null,
  })
    .select(
      "name type defaultCurrency settings createdAt updatedAt"
    )
    .sort({ createdAt: 1 })
    .lean();

  const workspaceMap = new Map(
    workspaces.map((workspace) => [
      workspace._id.toString(),
      workspace,
    ])
  );

  return memberships.flatMap((membership) => {
    const workspace = workspaceMap.get(
      membership.workspaceId.toString()
    );

    if (!workspace) {
      return [];
    }

    return [
      {
        id: workspace._id.toString(),
        name: workspace.name,
        type: workspace.type,
        defaultCurrency: workspace.defaultCurrency,
        settings: workspace.settings,
        role: membership.role,
        joinedAt: membership.joinedAt,
        createdAt: workspace.createdAt,
        updatedAt: workspace.updatedAt,
      },
    ];
  });
}

/**
 * Consultar un workspace verificando
 * que el usuario tenga membresía activa.
 */
export async function getWorkspaceById(
  workspaceId: string,
  userId: string
) {
  await connectDB();

  const workspaceObjectId = validateObjectId(
    workspaceId,
    "workspace"
  );

  const userObjectId = validateObjectId(userId, "user");

  const membership = await MembershipModel.findOne({
    workspaceId: workspaceObjectId,
    userId: userObjectId,
    status: "active",
  }).lean();

  if (!membership) {
    throw new Error("WORKSPACE_ACCESS_DENIED");
  }

  const workspace = await WorkspaceModel.findOne({
    _id: workspaceObjectId,
    deletedAt: null,
  }).lean();

  if (!workspace) {
    throw new Error("WORKSPACE_NOT_FOUND");
  }

  return {
    ...workspace,
    role: membership.role,
  };
}

/**
 * Actualizar información de un workspace.
 * Solo OWNER y ADMIN pueden modificarlo.
 */
export async function updateWorkspace(
  workspaceId: string,
  userId: string,
  input: UpdateWorkspaceInput
) {
  await connectDB();

  const workspaceObjectId = validateObjectId(
    workspaceId,
    "workspace"
  );

  const userObjectId = validateObjectId(userId, "user");

  const membership = await MembershipModel.findOne({
    workspaceId: workspaceObjectId,
    userId: userObjectId,
    status: "active",
  }).lean();

  if (
    !membership ||
    !["OWNER", "ADMIN"].includes(membership.role)
  ) {
    throw new Error("WORKSPACE_UPDATE_FORBIDDEN");
  }

  const update: Record<string, unknown> = {};

  if (input.name !== undefined) {
    const name = input.name.trim();

    if (name.length < 2 || name.length > 100) {
      throw new Error("INVALID_WORKSPACE_NAME");
    }

    update.name = name;
  }

  if (input.defaultCurrency !== undefined) {
    const currency = input.defaultCurrency.toUpperCase();

    if (!/^[A-Z]{3}$/.test(currency)) {
      throw new Error("INVALID_WORKSPACE_CURRENCY");
    }

    update.defaultCurrency = currency;
  }

  if (input.settings?.timezone !== undefined) {
    update["settings.timezone"] = validateTimezone(
      input.settings.timezone
    );
  }

  if (input.settings?.allowMemberInvites !== undefined) {
    if (typeof input.settings.allowMemberInvites !== "boolean") {
      throw new Error("INVALID_ALLOW_MEMBER_INVITES");
    }

    update["settings.allowMemberInvites"] =
      input.settings.allowMemberInvites;
  }

  if (Object.keys(update).length === 0) {
    throw new Error("EMPTY_WORKSPACE_UPDATE");
  }

  const workspace = await WorkspaceModel.findOneAndUpdate(
    {
      _id: workspaceObjectId,
      deletedAt: null,
    },
    {
      $set: update,
    },
    {
      new: true,
      runValidators: true,
    }
  );

  if (!workspace) {
    throw new Error("WORKSPACE_NOT_FOUND");
  }

  return workspace;
}


/**
 * Eliminar lógicamente un workspace compartido.
 * Verifica que el solicitante sea OWNER y revoca
 * todas las invitaciones pendientes.
 */
export async function deleteWorkspace(
  workspaceId: string,
  requesterId: string
): Promise<{
  workspaceId: string;
  deletedAt: Date;
}> {
  await connectDB();

  const workspaceObjectId = validateObjectId(
    workspaceId,
    "workspace"
  );

  const requesterObjectId = validateObjectId(
    requesterId,
    "requester"
  );

  const session = await mongoose.startSession();

  try {
    let result: {
      workspaceId: string;
      deletedAt: Date;
    } | null = null;

    await session.withTransaction(async () => {
      const ownerMembership = await MembershipModel.findOne({
        workspaceId: workspaceObjectId,
        userId: requesterObjectId,
        role: "OWNER",
        status: "active",
      }).session(session);

      if (!ownerMembership) {
        throw new Error("OWNER_NOT_FOUND");
      }

      const now = new Date();

      const workspace = await WorkspaceModel.findOneAndUpdate(
        {
          _id: workspaceObjectId,
          type: "shared",
          deletedAt: null,
        },
        {
          $set: {
            deletedAt: now,
          },
        },
        {
          new: true,
          session,
        }
      );

      if (!workspace) {
        const existingWorkspace = await WorkspaceModel.findById(
          workspaceObjectId
        ).session(session);

        if (!existingWorkspace) {
          throw new Error("WORKSPACE_NOT_FOUND");
        }

        if (existingWorkspace.type === "personal") {
          throw new Error("PERSONAL_WORKSPACE_CANNOT_BE_DELETED");
        }

        if (existingWorkspace.deletedAt) {
          throw new Error("WORKSPACE_ALREADY_DELETED");
        }

        throw new Error("WORKSPACE_ALREADY_DELETED");
      }

      await InvitationModel.updateMany(
        {
          workspaceId: workspaceObjectId,
          status: "pending",
        },
        {
          $set: {
            status: "revoked",
            revokedAt: now,
          },
        },
        { session }
      );

      result = {
        workspaceId: workspace._id.toString(),
        deletedAt: now,
      };
    });

    if (!result) {
      throw new Error("WORKSPACE_DELETION_FAILED");
    }

    return result;
  } finally {
    await session.endSession();
  }
}
