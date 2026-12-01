
import mongoose, { Types } from "mongoose";

import { connectDB } from "@/lib/mongodb/connection";

import { WorkspaceModel } from "./workspace.model";
import { MembershipModel } from "./membership.model";
import { UserModel } from "@/modules/users/user.model";

type MemberRole = "OWNER" | "ADMIN" | "EDITOR" | "VIEWER";
type AssignableRole = "ADMIN" | "EDITOR" | "VIEWER";

/**
 * Valida y convierte un identificador a ObjectId.
 */
function validateObjectId(id: string, field: string) {
  if (!Types.ObjectId.isValid(id)) {
    throw new Error(`INVALID_${field.toUpperCase()}_ID`);
  }

  return new Types.ObjectId(id);
}

/**
 * Verifica que el workspace exista, sea compartido
 * y no esté eliminado.
 */
async function ensureWorkspaceExists(
  workspaceId: Types.ObjectId,
  session?: mongoose.ClientSession
) {
  const query = WorkspaceModel.findOne({
    _id: workspaceId,
    type: "shared",
    deletedAt: null,
  });

  if (session) query.session(session);

  const workspace = await query;

  if (!workspace) {
    throw new Error("WORKSPACE_NOT_FOUND");
  }

  return workspace;
}

/**
 * Obtiene la membresía activa del usuario solicitante.
 */
async function getRequesterMembership(
  workspaceId: Types.ObjectId,
  userId: Types.ObjectId,
  session?: mongoose.ClientSession
) {
  const query = MembershipModel.findOne({
    workspaceId,
    userId,
    status: "active",
  });

  if (session) query.session(session);

  const membership = await query;

  if (!membership) {
    throw new Error("WORKSPACE_ACCESS_DENIED");
  }

  return membership;
}

/**
 * Determina si un usuario puede modificar
 * la membresía de otro usuario.
 */
function canManageMember(
  requesterRole: MemberRole,
  targetRole: MemberRole
) {
  if (requesterRole === "OWNER") {
    return true;
  }

  if (requesterRole === "ADMIN") {
    return targetRole !== "OWNER" && targetRole !== "ADMIN";
  }

  return false;
}

/**
 * Obtiene los miembros de un workspace.
 */
export async function getWorkspaceMembers(
  workspaceId: string,
  userId: string
) {
  await connectDB();

  const workspaceObjectId = validateObjectId(
    workspaceId,
    "workspace"
  );

  const userObjectId = validateObjectId(userId, "user");

  await getRequesterMembership(
    workspaceObjectId,
    userObjectId
  );

  await ensureWorkspaceExists(workspaceObjectId);

  return MembershipModel.find({
    workspaceId: workspaceObjectId,
  })
    .populate("userId", "name email avatar")
    .sort({ createdAt: 1 })
    .lean();
}

/**
 * Consulta la membresía de un usuario.
 */
export async function getMembershipByUser(
  workspaceId: string,
  userId: string,
  requesterId: string
) {
  await connectDB();

  const workspaceObjectId = validateObjectId(
    workspaceId,
    "workspace"
  );

  const targetUserId = validateObjectId(userId, "user");

  const requesterObjectId = validateObjectId(
    requesterId,
    "requester"
  );

  await getRequesterMembership(
    workspaceObjectId,
    requesterObjectId
  );

  await ensureWorkspaceExists(workspaceObjectId);

  const membership = await MembershipModel.findOne({
    workspaceId: workspaceObjectId,
    userId: targetUserId,
  })
    .populate("userId", "name email avatar")
    .lean();

  if (!membership) {
    throw new Error("MEMBERSHIP_NOT_FOUND");
  }

  return membership;
}

/**
 * Cambia el rol de un miembro.
 *
 * OWNER puede asignar ADMIN, EDITOR o VIEWER.
 * ADMIN solamente puede asignar EDITOR o VIEWER
 * a miembros que no sean OWNER ni ADMIN.
 */
export async function updateMemberRole(
  workspaceId: string,
  targetUserId: string,
  requesterId: string,
  newRole: AssignableRole
): Promise<InstanceType<typeof MembershipModel>> {
  await connectDB();

  const workspaceObjectId = validateObjectId(
    workspaceId,
    "workspace"
  );

  const targetObjectId = validateObjectId(
    targetUserId,
    "target_user"
  );

  const requesterObjectId = validateObjectId(
    requesterId,
    "requester"
  );

  if (!["ADMIN", "EDITOR", "VIEWER"].includes(newRole)) {
    throw new Error("INVALID_MEMBER_ROLE");
  }

  const session = await mongoose.startSession();

  try {
    let updatedMembership:
      | InstanceType<typeof MembershipModel>
      | null = null;

    await session.withTransaction(async () => {
      const requester = await getRequesterMembership(
        workspaceObjectId,
        requesterObjectId,
        session
      );

      await ensureWorkspaceExists(
        workspaceObjectId,
        session
      );

      const target = await MembershipModel.findOne({
        workspaceId: workspaceObjectId,
        userId: targetObjectId,
        status: "active",
      }).session(session);

      if (!target) {
        throw new Error("MEMBERSHIP_NOT_FOUND");
      }

      if (
        !canManageMember(
          requester.role as MemberRole,
          target.role as MemberRole
        )
      ) {
        throw new Error("MEMBERSHIP_UPDATE_FORBIDDEN");
      }

      if (
        requester.role === "ADMIN" &&
        newRole === "ADMIN"
      ) {
        throw new Error("ADMIN_CANNOT_ASSIGN_ADMIN");
      }

      if (target.role === "OWNER") {
        throw new Error("OWNER_ROLE_REQUIRES_TRANSFER");
      }

      target.role = newRole;

      await target.save({ session });

      updatedMembership = target;
    });

    if (!updatedMembership) {
      throw new Error("MEMBERSHIP_UPDATE_FAILED");
    }

    return updatedMembership;
  } finally {
    await session.endSession();
  }
}

/**
 * Suspende la membresía de un usuario.
 * Conserva el registro para mantener el historial.
 */
export async function suspendMember(
  workspaceId: string,
  targetUserId: string,
  requesterId: string
): Promise<InstanceType<typeof MembershipModel>> {
  await connectDB();

  const workspaceObjectId = validateObjectId(
    workspaceId,
    "workspace"
  );

  const targetObjectId = validateObjectId(
    targetUserId,
    "target_user"
  );

  const requesterObjectId = validateObjectId(
    requesterId,
    "requester"
  );

  const session = await mongoose.startSession();

  try {
    let suspendedMembership:
      | InstanceType<typeof MembershipModel>
      | null = null;

    await session.withTransaction(async () => {
      const requester = await getRequesterMembership(
        workspaceObjectId,
        requesterObjectId,
        session
      );

      await ensureWorkspaceExists(
        workspaceObjectId,
        session
      );

      const target = await MembershipModel.findOne({
        workspaceId: workspaceObjectId,
        userId: targetObjectId,
        status: "active",
      }).session(session);

      if (!target) {
        throw new Error("MEMBERSHIP_NOT_FOUND");
      }

      if (
        !canManageMember(
          requester.role as MemberRole,
          target.role as MemberRole
        )
      ) {
        throw new Error("MEMBERSHIP_SUSPEND_FORBIDDEN");
      }

      if (target.role === "OWNER") {
        throw new Error("OWNER_CANNOT_BE_SUSPENDED");
      }

      target.status = "suspended";
      target.joinedAt = null;

      await target.save({ session });

      suspendedMembership = target;
    });

    if (!suspendedMembership) {
      throw new Error("MEMBERSHIP_SUSPEND_FAILED");
    }

    return suspendedMembership;
  } finally {
    await session.endSession();
  }
}

/**
 * Transfiere la propiedad de un workspace.
 *
 * El OWNER actual pasa a ser ADMIN.
 * El nuevo propietario pasa a ser OWNER.
 */
export async function transferOwnership(
  workspaceId: string,
  newOwnerId: string,
  requesterId: string
): Promise<{
  previousOwnerId: string;
  newOwnerId: string;
}> {
  await connectDB();

  const workspaceObjectId = validateObjectId(
    workspaceId,
    "workspace"
  );

  const newOwnerObjectId = validateObjectId(
    newOwnerId,
    "new_owner"
  );

  const requesterObjectId = validateObjectId(
    requesterId,
    "requester"
  );

  if (newOwnerObjectId.equals(requesterObjectId)) {
    throw new Error("USER_ALREADY_OWNER");
  }

  const session = await mongoose.startSession();

  try {
    let result: {
      previousOwnerId: string;
      newOwnerId: string;
    } | null = null;

    await session.withTransaction(async () => {
      const currentOwner = await getRequesterMembership(
        workspaceObjectId,
        requesterObjectId,
        session
      );

      await ensureWorkspaceExists(
        workspaceObjectId,
        session
      );

      if (currentOwner.role !== "OWNER") {
        throw new Error("ONLY_OWNER_CAN_TRANSFER");
      }

      const newOwner = await MembershipModel.findOne({
        workspaceId: workspaceObjectId,
        userId: newOwnerObjectId,
        status: "active",
      }).session(session);

      if (!newOwner) {
        throw new Error("NEW_OWNER_NOT_ACTIVE_MEMBER");
      }

      // Liberar primero el índice único de OWNER.
      currentOwner.role = "ADMIN";
      await currentOwner.save({ session });

      // Asignar la propiedad al nuevo miembro.
      newOwner.role = "OWNER";
      await newOwner.save({ session });

      result = {
        previousOwnerId: requesterObjectId.toString(),
        newOwnerId: newOwnerObjectId.toString(),
      };
    });

    if (!result) {
      throw new Error("OWNERSHIP_TRANSFER_FAILED");
    }

    return result;
  } finally {
    await session.endSession();
  }
}


interface GetWorkspaceMembersPaginatedInput {
  workspaceId: string;
  requesterId: string;
  page: number;
  limit: number;
}

export async function getWorkspaceMembersPaginated({
  workspaceId,
  requesterId,
  page,
  limit,
}: GetWorkspaceMembersPaginatedInput) {
  await connectDB();

  const workspaceObjectId = validateObjectId(
    workspaceId,
    "workspace"
  );

  const requesterObjectId = validateObjectId(
    requesterId,
    "requester"
  );

  if (
    !Number.isSafeInteger(page) ||
    page < 1 ||
    !Number.isSafeInteger(limit) ||
    limit < 1 ||
    limit > 100
  ) {
    throw new Error("INVALID_PAGINATION");
  }

  await getRequesterMembership(
    workspaceObjectId,
    requesterObjectId
  );

  await ensureWorkspaceExists(workspaceObjectId);

  const skip = (page - 1) * limit;

  if (!Number.isSafeInteger(skip)) {
    throw new Error("INVALID_PAGINATION");
  }

  const [memberships, total] = await Promise.all([
    MembershipModel.find({
      workspaceId: workspaceObjectId,
    })
      .select("userId role status joinedAt createdAt")
      .sort({ createdAt: 1, _id: 1 })
      .skip(skip)
      .limit(limit)
      .lean(),

    MembershipModel.countDocuments({
      workspaceId: workspaceObjectId,
    }),
  ]);

  const userIds = memberships.map(
    (membership) => membership.userId
  );

  const users = userIds.length
    ? await UserModel.find({
        _id: { $in: userIds },
      })
        .select("name email avatar status")
        .lean()
    : [];

  const userMap = new Map(
    users.map((user) => [
      user._id.toString(),
      user,
    ])
  );

  const data = memberships.flatMap((membership) => {
    const user = userMap.get(
      membership.userId.toString()
    );

    if (!user) {
      return [];
    }

    return [
      {
        id: user._id.toString(),
        name: user.name,
        email: user.email,
        avatar: user.avatar,
        userStatus: user.status,
        role: membership.role,
        membershipStatus: membership.status,
        joinedAt: membership.joinedAt,
        createdAt: membership.createdAt,
      },
    ];
  });

  return {
    data,
    pagination: {
      page,
      limit,
      total,
      totalPages: Math.ceil(total / limit),
    },
  };
}
