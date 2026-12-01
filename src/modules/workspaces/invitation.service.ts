
import {
  createHash,
  randomBytes,
} from "node:crypto";

import mongoose, { Types } from "mongoose";

import { connectDB } from "@/lib/mongodb/connection";

import { UserModel } from "@/modules/users/user.model";

import { WorkspaceModel } from "./workspace.model";
import { MembershipModel } from "./membership.model";
import { InvitationModel } from "./invitation.model";

type InvitationRole = "ADMIN" | "EDITOR" | "VIEWER";
type MemberRole = "OWNER" | "ADMIN" | "EDITOR" | "VIEWER";

const INVITATION_EXPIRATION_DAYS = 7;

function validateObjectId(id: string, field: string) {
  if (!Types.ObjectId.isValid(id)) {
    throw new Error(`INVALID_${field.toUpperCase()}_ID`);
  }

  return new Types.ObjectId(id);
}

function normalizeEmail(email: string) {
  return email.trim().toLowerCase();
}

function hashToken(token: string) {
  return createHash("sha256")
    .update(token)
    .digest("hex");
}

function canManageInvitations(role: MemberRole) {
  return role === "OWNER" || role === "ADMIN";
}

/**
 * Crear una invitación para un workspace compartido.
 *
 * El token original se devuelve una sola vez.
 * En MongoDB solamente se almacena su hash.
 */
export async function createInvitation(input: {
  workspaceId: string;
  requesterId: string;
  email: string;
  role?: InvitationRole;
}) {
  await connectDB();

  const workspaceId = validateObjectId(
    input.workspaceId,
    "workspace"
  );

  const requesterId = validateObjectId(
    input.requesterId,
    "requester"
  );

  const email = normalizeEmail(input.email);
  const role = input.role ?? "VIEWER";

  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    throw new Error("INVALID_INVITATION_EMAIL");
  }

  if (!["ADMIN", "EDITOR", "VIEWER"].includes(role)) {
    throw new Error("INVALID_INVITATION_ROLE");
  }

  const workspace = await WorkspaceModel.findOne({
    _id: workspaceId,
    type: "shared",
    deletedAt: null,
  });

  if (!workspace) {
    throw new Error("WORKSPACE_NOT_FOUND");
  }

  const requester = await MembershipModel.findOne({
    workspaceId,
    userId: requesterId,
    status: "active",
  }).select("role");

  if (
    !requester ||
    !canManageInvitations(requester.role as MemberRole)
  ) {
    throw new Error("INVITATION_CREATE_FORBIDDEN");
  }

  if (role === "ADMIN" && requester.role !== "OWNER") {
    throw new Error("ONLY_OWNER_CAN_INVITE_ADMIN");
  }

  if (
    !workspace.settings?.allowMemberInvites &&
    requester.role !== "OWNER"
  ) {
    throw new Error("MEMBER_INVITATIONS_DISABLED");
  }

  const existingUser = await UserModel.findOne({ email })
    .select("_id");

  if (existingUser) {
    const existingMembership = await MembershipModel.findOne({
      workspaceId,
      userId: existingUser._id,
      status: "active",
    });

    if (existingMembership) {
      throw new Error("USER_ALREADY_WORKSPACE_MEMBER");
    }
  }

  const now = new Date();

  await InvitationModel.updateMany(
    {
      workspaceId,
      email,
      status: "pending",
      expiresAt: { $lte: now },
    },
    {
      $set: { status: "expired" },
    }
  );

  const existingInvitation = await InvitationModel.findOne({
    workspaceId,
    email,
    status: "pending",
  });

  if (existingInvitation) {
    throw new Error("PENDING_INVITATION_ALREADY_EXISTS");
  }

  const token = randomBytes(32).toString("hex");
  const tokenHash = hashToken(token);

  const expiresAt = new Date(
    now.getTime() +
      INVITATION_EXPIRATION_DAYS * 24 * 60 * 60 * 1000
  );

  let invitation;

  try {
    invitation = await InvitationModel.create({
      workspaceId,
      email,
      role,
      tokenHash,
      status: "pending",
      invitedBy: requesterId,
      expiresAt,
    });
  } catch (error) {
    if (
      error &&
      typeof error === "object" &&
      "code" in error &&
      error.code === 11000
    ) {
      throw new Error("PENDING_INVITATION_ALREADY_EXISTS");
    }

    throw error;
  }

  return {
    invitation: {
      id: invitation._id.toString(),
      workspaceId: invitation.workspaceId.toString(),
      email: invitation.email,
      role: invitation.role,
      status: invitation.status,
      expiresAt: invitation.expiresAt,
    },
    token,
  };
}

/**
 * Consultar invitaciones de un workspace.
 */
export async function getWorkspaceInvitations(
  workspaceId: string,
  requesterId: string,
  pagination: {
    page: number;
    limit: number;
  }
) {
  await connectDB();

  const workspaceObjectId = validateObjectId(
    workspaceId,
    "workspace"
  );

  const requesterObjectId = validateObjectId(
    requesterId,
    "requester"
  );

  const requester = await MembershipModel.findOne({
    workspaceId: workspaceObjectId,
    userId: requesterObjectId,
    status: "active",
  }).select("role");

  if (
    !requester ||
    !canManageInvitations(requester.role as MemberRole)
  ) {
    throw new Error("INVITATION_ACCESS_DENIED");
  }

  const workspace = await WorkspaceModel.findOne({
    _id: workspaceObjectId,
    type: "shared",
    deletedAt: null,
  }).select("_id");

  if (!workspace) {
    throw new Error("WORKSPACE_NOT_FOUND");
  }

  const { page, limit } = pagination;

  if (
    !Number.isSafeInteger(page) ||
    page < 1 ||
    !Number.isSafeInteger(limit) ||
    limit < 1 ||
    limit > 100
  ) {
    throw new Error("INVALID_PAGINATION");
  }

  const now = new Date();

  await InvitationModel.updateMany(
    {
      workspaceId: workspaceObjectId,
      status: "pending",
      expiresAt: { $lte: now },
    },
    {
      $set: { status: "expired" },
    }
  );

  const skip = (page - 1) * limit;

  if (!Number.isSafeInteger(skip)) {
    throw new Error("INVALID_PAGINATION");
  }

  const filter = {
    workspaceId: workspaceObjectId,
    status: "pending",
  };

  const [invitations, total] = await Promise.all([
    InvitationModel.find(filter)
      .select("email role invitedBy expiresAt createdAt")
      .populate("invitedBy", "name email avatar")
      .sort({ createdAt: -1, _id: -1 })
      .skip(skip)
      .limit(limit)
      .lean(),

    InvitationModel.countDocuments(filter),
  ]);

  return {
    invitations,
    pagination: {
      page,
      limit,
      total,
      totalPages: Math.ceil(total / limit),
    },
  };
}

/**
 * Regenerar el token de una invitación pendiente.
 *
 * El token anterior queda invalidado inmediatamente.
 * El nuevo token solo se devuelve una vez.
 * La invitación obtiene otros 7 días de vigencia.
 */
export async function regenerateInvitationToken(input: {
  workspaceId: string;
  invitationId: string;
  requesterId: string;
}) {
  await connectDB();

  const workspaceId = validateObjectId(
    input.workspaceId,
    "workspace"
  );

  const invitationId = validateObjectId(
    input.invitationId,
    "invitation"
  );

  const requesterId = validateObjectId(
    input.requesterId,
    "requester"
  );

  const requester = await MembershipModel.findOne({
    workspaceId,
    userId: requesterId,
    status: "active",
  }).select("role");

  if (
    !requester ||
    !canManageInvitations(requester.role as MemberRole)
  ) {
    throw new Error("INVITATION_REGENERATE_FORBIDDEN");
  }

  const workspace = await WorkspaceModel.findOne({
    _id: workspaceId,
    type: "shared",
    deletedAt: null,
  });

  if (!workspace) {
    throw new Error("WORKSPACE_NOT_FOUND");
  }

  const invitation = await InvitationModel.findOne({
    _id: invitationId,
    workspaceId,
  }).select("+tokenHash");

  if (!invitation) {
    throw new Error("INVITATION_NOT_FOUND");
  }

  if (invitation.status !== "pending") {
    throw new Error("INVITATION_NOT_PENDING");
  }

  const now = new Date();

  if (invitation.expiresAt <= now) {
    invitation.status = "expired";
    await invitation.save();

    throw new Error("INVITATION_EXPIRED");
  }

  // Mantener las restricciones originales de creación.
  if (
    invitation.role === "ADMIN" &&
    requester.role !== "OWNER"
  ) {
    throw new Error("ONLY_OWNER_CAN_INVITE_ADMIN");
  }

  if (
    !workspace.settings?.allowMemberInvites &&
    requester.role !== "OWNER"
  ) {
    throw new Error("MEMBER_INVITATIONS_DISABLED");
  }

  const token = randomBytes(32).toString("hex");
  const tokenHash = hashToken(token);

  const expiresAt = new Date(
    now.getTime() +
      INVITATION_EXPIRATION_DAYS * 24 * 60 * 60 * 1000
  );

  // Actualización atómica para evitar regeneraciones concurrentes.
  const updatedInvitation = await InvitationModel.findOneAndUpdate(
    {
      _id: invitationId,
      workspaceId,
      status: "pending",
      expiresAt: { $gt: now },
      tokenHash: invitation.tokenHash,
    },
    {
      $set: {
        tokenHash,
        expiresAt,
        regeneratedAt: now,
      },
      $inc: {
        regenerationCount: 1,
      },
    },
    {
      new: true,
      runValidators: true,
    }
  ).select("_id email role status expiresAt regeneratedAt regenerationCount");

  if (!updatedInvitation) {
    throw new Error("INVITATION_REGENERATION_CONFLICT");
  }

  return {
    invitation: {
      id: updatedInvitation._id.toString(),
      email: updatedInvitation.email,
      role: updatedInvitation.role,
      status: updatedInvitation.status,
      expiresAt: updatedInvitation.expiresAt,
      regeneratedAt: updatedInvitation.regeneratedAt,
      regenerationCount: updatedInvitation.regenerationCount,
    },
    token,
  };
}

/**
 * Aceptar una invitación.
 *
 * El usuario se identifica mediante su sesión autenticada.
 * Su correo debe coincidir con el correo invitado.
 */

type AcceptInvitationResult =
  | {
      status: "accepted";
      workspaceId: string;
      role: InvitationRole;
    }
  | {
      status:
        | "not_found"
        | "expired"
        | "email_mismatch"
        | "already_member"
        | "invalid_owner_membership";
    };

export async function acceptInvitation(
  token: string,
  userId: string
): Promise<AcceptInvitationResult> {
  await connectDB();

  const userObjectId = validateObjectId(userId, "user");

  if (!/^[a-f0-9]{64}$/i.test(token)) {
    throw new Error("INVALID_INVITATION_TOKEN");
  }

  const user = await UserModel.findOne({
    _id: userObjectId,
    status: "active",
  }).select("_id email");

  if (!user) {
    throw new Error("USER_NOT_FOUND_OR_INACTIVE");
  }

  const tokenHash = hashToken(token);
  const session = await mongoose.startSession();

  try {
    let result: AcceptInvitationResult = {
      status: "not_found",
    };

    await session.withTransaction(async () => {
      const invitation = await InvitationModel.findOne({
        tokenHash,
        status: "pending",
      }).session(session);

      if (!invitation) {
        result = { status: "not_found" };
        return;
      }

      const now = new Date();

      if (invitation.expiresAt <= now) {
        invitation.status = "expired";
        await invitation.save({ session });

        result = { status: "expired" };
        return;
      }

      if (
        normalizeEmail(user.email) !== invitation.email
      ) {
        result = { status: "email_mismatch" };
        return;
      }

      const workspace = await WorkspaceModel.findOne({
        _id: invitation.workspaceId,
        type: "shared",
        deletedAt: null,
      }).session(session);

      if (!workspace) {
        result = { status: "not_found" };
        return;
      }

      const membership = await MembershipModel.findOne({
        workspaceId: invitation.workspaceId,
        userId: userObjectId,
      }).session(session);

      if (membership?.role === "OWNER") {
        result = { status: "invalid_owner_membership" };
        return;
      }

      if (membership?.status === "active") {
        result = { status: "already_member" };
        return;
      }

      const acceptedAt = new Date();

      if (membership) {
        membership.role = invitation.role;
        membership.status = "active";
        membership.joinedAt = acceptedAt;

        await membership.save({ session });
      } else {
        await MembershipModel.create(
          [
            {
              workspaceId: invitation.workspaceId,
              userId: userObjectId,
              role: invitation.role,
              status: "active",
              joinedAt: acceptedAt,
            },
          ],
          { session }
        );
      }

      invitation.status = "accepted";
      invitation.acceptedAt = acceptedAt;

      await invitation.save({ session });

      result = {
        status: "accepted",
        workspaceId: invitation.workspaceId.toString(),
        role: invitation.role,
      };
    });

    return result;
  } finally {
    await session.endSession();
  }
}

type InvitationPreviewResult =
  | {
      status: "available";
      invitation: {
        workspaceId: string;
        workspaceName: string;
        email: string;
        role: InvitationRole;
        expiresAt: Date;
        invitedBy: {
          name: string;
          email: string;
        } | null;
      };
    }
  | {
      status:
        | "not_found"
        | "expired"
        | "revoked"
        | "accepted"
        | "declined"
        | "email_mismatch"
        | "workspace_unavailable";
    };

/**
 * Consultar los datos de una invitación antes de aceptarla
 * o rechazarla.
 *
 * Solo el usuario autenticado cuyo correo coincide con
 * el destinatario puede consultar su estado.
 */
export async function getInvitationPreview(
  token: string,
  userId: string
): Promise<InvitationPreviewResult> {
  await connectDB();

  const userObjectId = validateObjectId(userId, "user");

  if (!/^[a-f0-9]{64}$/i.test(token)) {
    throw new Error("INVALID_INVITATION_TOKEN");
  }

  const user = await UserModel.findOne({
    _id: userObjectId,
    status: "active",
  }).select("_id email");

  if (!user) {
    throw new Error("USER_NOT_FOUND_OR_INACTIVE");
  }

  const tokenHash = hashToken(token);

  // Buscar por hash sin filtrar por estado.
  const invitation = await InvitationModel.findOne({
    tokenHash,
  });

  if (!invitation) {
    return { status: "not_found" };
  }

  // No revelar el estado de la invitación a otro usuario.
  if (normalizeEmail(user.email) !== invitation.email) {
    return { status: "email_mismatch" };
  }

  // Devolver los estados finales directamente.
  if (invitation.status === "revoked") {
    return { status: "revoked" };
  }

  if (invitation.status === "accepted") {
    return { status: "accepted" };
  }

  if (invitation.status === "declined") {
    return { status: "declined" };
  }

  if (invitation.status === "expired") {
    return { status: "expired" };
  }

  const now = new Date();

  // Una invitación pendiente puede haber vencido
  // aunque todavía no se haya actualizado en MongoDB.
  if (invitation.expiresAt <= now) {
    invitation.status = "expired";
    await invitation.save();

    return { status: "expired" };
  }

  const workspace = await WorkspaceModel.findOne({
    _id: invitation.workspaceId,
    type: "shared",
    deletedAt: null,
  }).select("name");

  if (!workspace) {
    return { status: "workspace_unavailable" };
  }

  const inviter = await UserModel.findOne({
    _id: invitation.invitedBy,
  }).select("name email");

  return {
    status: "available",
    invitation: {
      workspaceId: workspace._id.toString(),
      workspaceName: workspace.name,
      email: invitation.email,
      role: invitation.role,
      expiresAt: invitation.expiresAt,
      invitedBy: inviter
        ? {
            name: inviter.name,
            email: inviter.email,
          }
        : null,
    },
  };
}

/**
 * Revocar una invitación pendiente.
 */
export async function revokeInvitation(
  workspaceId: string,
  invitationId: string,
  requesterId: string
) {
  await connectDB();

  const workspaceObjectId = validateObjectId(
    workspaceId,
    "workspace"
  );

  const invitationObjectId = validateObjectId(
    invitationId,
    "invitation"
  );

  const requesterObjectId = validateObjectId(
    requesterId,
    "requester"
  );

  const requester = await MembershipModel.findOne({
    workspaceId: workspaceObjectId,
    userId: requesterObjectId,
    status: "active",
  }).select("role");

  if (
    !requester ||
    !canManageInvitations(requester.role as MemberRole)
  ) {
    throw new Error("INVITATION_REVOKE_FORBIDDEN");
  }

  const workspace = await WorkspaceModel.findOne({
    _id: workspaceObjectId,
    type: "shared",
    deletedAt: null,
  }).select("_id");

  if (!workspace) {
    throw new Error("WORKSPACE_NOT_FOUND");
  }

  const now = new Date();

  const invitation = await InvitationModel.findOneAndUpdate(
    {
      _id: invitationObjectId,
      workspaceId: workspaceObjectId,
      status: "pending",
      expiresAt: { $gt: now },
    },
    {
      $set: {
        status: "revoked",
        revokedAt: now,
      },
    },
    {
      new: true,
      runValidators: true,
    }
  ).select("_id email role status revokedAt");

  if (invitation) {
    return invitation;
  }

  const existing = await InvitationModel.findOne({
    _id: invitationObjectId,
    workspaceId: workspaceObjectId,
  }).select("_id status expiresAt");

  if (!existing) {
    throw new Error("INVITATION_NOT_FOUND");
  }

  if (
    existing.status === "pending" &&
    existing.expiresAt <= now
  ) {
    await InvitationModel.updateOne(
      {
        _id: invitationObjectId,
        workspaceId: workspaceObjectId,
        status: "pending",
      },
      {
        $set: { status: "expired" },
      }
    );

    throw new Error("INVITATION_EXPIRED");
  }

  throw new Error("INVITATION_NOT_PENDING");
}

/**
 * Rechazar una invitación pendiente.
 *
 * El usuario debe estar autenticado y su correo
 * debe coincidir con el correo invitado.
 */
type DeclineInvitationResult =
  | {
      status: "declined";
      workspaceId: string;
    }
  | {
      status: "not_found" | "expired" | "email_mismatch";
    };

export async function declineInvitation(
  token: string,
  userId: string
): Promise<DeclineInvitationResult> {
  await connectDB();

  const userObjectId = validateObjectId(userId, "user");

  if (!/^[a-f0-9]{64}$/i.test(token)) {
    throw new Error("INVALID_INVITATION_TOKEN");
  }

  const user = await UserModel.findOne({
    _id: userObjectId,
    status: "active",
  }).select("_id email");

  if (!user) {
    throw new Error("USER_NOT_FOUND_OR_INACTIVE");
  }

  const tokenHash = hashToken(token);
  const session = await mongoose.startSession();

  try {
    let result: DeclineInvitationResult = {
      status: "not_found",
    };

    await session.withTransaction(async () => {
      const invitation = await InvitationModel.findOne({
        tokenHash,
        status: "pending",
      }).session(session);

      if (!invitation) {
        result = { status: "not_found" };
        return;
      }

      const now = new Date();

      if (invitation.expiresAt <= now) {
        invitation.status = "expired";
        await invitation.save({ session });

        result = { status: "expired" };
        return;
      }

      if (normalizeEmail(user.email) !== invitation.email) {
        result = { status: "email_mismatch" };
        return;
      }

      const workspace = await WorkspaceModel.findOne({
        _id: invitation.workspaceId,
        type: "shared",
        deletedAt: null,
      }).session(session);

      if (!workspace) {
        result = { status: "not_found" };
        return;
      }

      invitation.status = "declined";
      invitation.declinedAt = now;

      await invitation.save({ session });

      result = {
        status: "declined",
        workspaceId: invitation.workspaceId.toString(),
      };
    });

    return result;
  } finally {
    await session.endSession();
  }
}
