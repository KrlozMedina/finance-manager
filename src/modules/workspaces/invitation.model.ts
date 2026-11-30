
import {
  InferSchemaType,
  Schema,
  model,
  models,
} from "mongoose";

const invitationSchema = new Schema(
  {
    workspaceId: {
      type: Schema.Types.ObjectId,
      ref: "Workspace",
      required: true,
    },

    email: {
      type: String,
      required: true,
      lowercase: true,
      trim: true,
      maxlength: 254,
      match: /^[^\\s@]+@[^\\s@]+\\.[^\\s@]+$/,
    },

    role: {
      type: String,
      enum: ["ADMIN", "EDITOR", "VIEWER"],
      required: true,
      default: "VIEWER",
    },

    tokenHash: {
      type: String,
      required: true,
      unique: true,
      select: false,
    },

    status: {
      type: String,
      enum: ["pending", "accepted", "revoked", "expired", "declined"],
      required: true,
      default: "pending",
    },

    invitedBy: {
      type: Schema.Types.ObjectId,
      ref: "User",
      required: true,
    },

    expiresAt: {
      type: Date,
      required: true,
    },

    regeneratedAt: {
      type: Date,
      default: null,
    },

    regenerationCount: {
      type: Number,
      required: true,
      default: 0,
      min: 0,
    },

    acceptedAt: {
      type: Date,
      default: null,
    },

    revokedAt: {
      type: Date,
      default: null,
    },

    declinedAt: {
      type: Date,
      default: null,
    },
  },
  {
    timestamps: true,
    versionKey: false,
    collection: "invitations",
  }
);

// Consultar invitaciones de un workspace.
invitationSchema.index({
  workspaceId: 1,
  status: 1,
  createdAt: -1,
});

// Consultar invitaciones por correo.
invitationSchema.index({
  email: 1,
  status: 1,
});

// Consultar invitaciones pendientes por expiración.
invitationSchema.index({
  expiresAt: 1,
  status: 1,
});

invitationSchema.index(
  {
    workspaceId: 1,
    email: 1,
  },
  {
    unique: true,
    partialFilterExpression: {
      status: "pending",
    },
    name: "unique_pending_invitation_per_workspace_email",
  }
);

invitationSchema.pre("validate", function () {
  if (this.status === "accepted" && !this.acceptedAt) {
    this.invalidate(
      "acceptedAt",
      "Una invitación aceptada debe tener fecha de aceptación."
    );
  }

  if (this.status === "revoked" && !this.revokedAt) {
    this.invalidate(
      "revokedAt",
      "Una invitación revocada debe tener fecha de revocación."
    );
  }

  if (this.status === "declined" && !this.declinedAt) {
    this.invalidate(
      "declinedAt",
      "Una invitación rechazada debe tener fecha de rechazo."
    );
  }

  if (this.status !== "accepted" && this.acceptedAt) {
    this.invalidate(
      "acceptedAt",
      "Solo las invitaciones aceptadas pueden tener fecha de aceptación."
    );
  }

  if (this.status !== "revoked" && this.revokedAt) {
    this.invalidate(
      "revokedAt",
      "Solo las invitaciones revocadas pueden tener fecha de revocación."
    );
  }

  if (this.status !== "declined" && this.declinedAt) {
    this.invalidate(
      "declinedAt",
      "Solo las invitaciones rechazadas pueden tener fecha de rechazo."
    );
  }

  if (this.regenerationCount === 0 && this.regeneratedAt) {
    this.invalidate(
      "regeneratedAt",
      "Una invitación sin regeneraciones no debe tener fecha de regeneración."
    );
  }

  if (this.regenerationCount > 0 && !this.regeneratedAt) {
    this.invalidate(
      "regeneratedAt",
      "Una invitación regenerada debe tener fecha de regeneración."
    );
  }
});

invitationSchema.pre("validate", function () {
  if (
    this.expiresAt &&
    this.createdAt &&
    this.expiresAt <= this.createdAt
  ) {
    this.invalidate(
      "expiresAt",
      "La fecha de expiración debe ser posterior a la creación."
    );
  }
});

export type Invitation = InferSchemaType<
  typeof invitationSchema
>;

export const InvitationModel =
  models.Invitation ??
  model("Invitation", invitationSchema);
