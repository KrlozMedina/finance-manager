import mongoose from "mongoose";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const categoryMocks = vi.hoisted(() => ({
  findOne: vi.fn(),
  exists: vi.fn(),
}));

vi.mock("./category.model", () => ({
  CategoryModel: {
    findOne: categoryMocks.findOne,
    exists: categoryMocks.exists,
  },
}));

import {
  updateCategory,
} from "./category.service";

const workspaceId = new mongoose.Types.ObjectId().toString();
const categoryId = new mongoose.Types.ObjectId().toString();

function makeCategory(overrides: Record<string, unknown> = {}) {
  return {
    _id: new mongoose.Types.ObjectId(categoryId),
    workspaceId: new mongoose.Types.ObjectId(workspaceId),
    key: "financial_obligations",
    name: "Obligaciones financieras",
    type: "expense",
    parentId: null,
    icon: "landmark",
    color: "#64748b",
    status: "active",
    save: vi.fn().mockResolvedValue(undefined),
    ...overrides,
  };
}

describe("updateCategory - categoría Obligaciones financieras", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("impide renombrar la categoría predeterminada", async () => {
    const category = makeCategory();
    categoryMocks.findOne.mockResolvedValue(category);

    await expect(
      updateCategory({
        workspaceId,
        categoryId,
        name: "Préstamos",
      })
    ).rejects.toMatchObject({
      name: "CategoryServiceError",
      statusCode: 409,
    });

    expect(category.save).not.toHaveBeenCalled();
    expect(categoryMocks.findOne).toHaveBeenCalledTimes(1);
  });

  it("impide archivar la categoría predeterminada", async () => {
    const category = makeCategory();
    categoryMocks.findOne.mockResolvedValue(category);

    await expect(
      updateCategory({
        workspaceId,
        categoryId,
        status: "archived",
      })
    ).rejects.toMatchObject({
      name: "CategoryServiceError",
      statusCode: 409,
    });

    expect(category.save).not.toHaveBeenCalled();
    expect(categoryMocks.findOne).toHaveBeenCalledTimes(1);
  });

  it("permite modificar el icono y el color de la categoría predeterminada", async () => {
    const category = makeCategory();
    categoryMocks.findOne.mockResolvedValue(category);

    const result = await updateCategory({
      workspaceId,
      categoryId,
      icon: "wallet",
      color: "#123ABC",
    });

    expect(result.icon).toBe("wallet");
    expect(result.color).toBe("#123ABC");
    expect(category.save).toHaveBeenCalledTimes(1);
  });

  it("permite renombrar una categoría normal", async () => {
    const category = makeCategory({
      key: undefined,
      name: "Compras",
    });
    categoryMocks.findOne
      .mockResolvedValueOnce(category)
      .mockResolvedValueOnce(null);

    const result = await updateCategory({
      workspaceId,
      categoryId,
      name: "Mercado",
    });

    expect(result.name).toBe("Mercado");
    expect(category.save).toHaveBeenCalledTimes(1);
  });

  it("permite archivar una categoría normal sin subcategorías activas", async () => {
    const category = makeCategory({
      key: undefined,
      name: "Compras",
    });
    categoryMocks.findOne.mockResolvedValue(category);
    categoryMocks.exists.mockResolvedValue(null);

    const result = await updateCategory({
      workspaceId,
      categoryId,
      status: "archived",
    });

    expect(result.status).toBe("archived");
    expect(categoryMocks.exists).toHaveBeenCalledTimes(1);
    expect(category.save).toHaveBeenCalledTimes(1);
  });
});
