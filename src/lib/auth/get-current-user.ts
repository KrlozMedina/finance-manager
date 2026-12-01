
import "server-only";

import mongoose from "mongoose";

import { auth } from "@/auth";
import { connectDB } from "@/lib/mongodb/connection";
import { UserModel } from "@/modules/users/user.model";

export async function getCurrentUser() {
  const session = await auth();

  const userId = session?.user?.id;

  if (!userId || !mongoose.isValidObjectId(userId)) {
    return null;
  }

  await connectDB();

  const user = await UserModel.findById(userId)
    .select("_id name email avatar preferences status")
    .lean();

  if (!user || user.status !== "active") {
    return null;
  }

  return user;
}
