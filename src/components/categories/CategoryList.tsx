"use client";

import { useEffect, useMemo, useState } from "react";
import { useWorkspace } from "@/contexts/WorkspaceProvider";
import Button from "@/components/ui/Button";
import type {
  Category,
  CategoriesResponse,
} from "@/modules/categories/category.types";

import styles from "./CategoryList.module.scss";
import Modal from "@/components/ui/Modal";
import CategoryForm from "@/components/categories/CategoryForm";
import CategoryIcon from "@/components/categories/CategoryIcon";
import { Search } from "lucide-react";
import { Pencil, Archive, ArchiveRestore } from "lucide-react";

type CategoryTab = "income" | "expense";

function filterCategories(
  categories: Category[],
  search: string
): Category[] {
  return categories.reduce<Category[]>((result, category) => {
    const children = filterCategories(category.children, search);
    const matches = category.name.toLowerCase().includes(search);

    if (matches || children.length > 0) {
      result.push({
        ...category,
        children,
      });
    }

    return result;
  }, []);
}

function countCategories(categories: Category[]): number {
  return categories.reduce(
    (total, category) => total + 1 + countCategories(category.children),
    0
  );
}

export default function CategoryList() {
  const [income, setIncome] = useState<Category[]>([]);
  const [expense, setExpense] = useState<Category[]>([]);

  const [tab, setTab] = useState<CategoryTab>("expense");
  const [search, setSearch] = useState("");
  const [includeArchived, setIncludeArchived] = useState(false);

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [reloadKey, setReloadKey] = useState(0);

  const { activeWorkspace, isLoading: isWorkspaceLoading } = useWorkspace();
  const workspaceId = activeWorkspace?.id;

  const [createModalOpen, setCreateModalOpen] = useState(false);
  const [editingCategory, setEditingCategory] =
    useState<Category | null>(null);

  const [categoryActionId, setCategoryActionId] =
    useState<string | null>(null);

  useEffect(() => {
    if (isWorkspaceLoading || !workspaceId) return;

    const controller = new AbortController();

    async function loadCategories() {
      try {
        setLoading(true);
        setError("");

        const params = new URLSearchParams({
          includeArchived: String(includeArchived),
        });

        const response = await fetch(
          `/api/v1/categories?${params.toString()}`,
          {
            method: "GET",
            credentials: "include",
            cache: "no-store",
            signal: controller.signal,
          }
        );

        const result: CategoriesResponse = await response.json();

        if (!response.ok || !result.success || !result.data) {
          throw new Error(
            result.message || "No fue posible consultar las categorías."
          );
        }

        setIncome(result.data.income);
        setExpense(result.data.expense);
      } catch (err) {
        if (err instanceof Error && err.name === "AbortError") return;

        setError(
          err instanceof Error
            ? err.message
            : "Ocurrió un error inesperado."
        );
      } finally {
        if (!controller.signal.aborted) {
          setLoading(false);
        }
      }
    }

    void loadCategories();

    return () => controller.abort();
  }, [
    workspaceId,
    isWorkspaceLoading,
    includeArchived,
    reloadKey,
  ]);

  const categories = tab === "income" ? income : expense;

  const filteredCategories = useMemo(
    () => filterCategories(categories, search.trim().toLowerCase()),
    [categories, search]
  );

  const incomeCount = countCategories(income);
  const expenseCount = countCategories(expense);

  const refreshCategories = () => {
    setReloadKey((current) => current + 1);
  };

  const closeCreateModal = () => {
    setCreateModalOpen(false);
  };

  const handleCreateSuccess = () => {
    closeCreateModal();
    refreshCategories();
  };

  const handleEditSuccess = () => {
    setEditingCategory(null);
    refreshCategories();
  };

  const handleToggleStatus = async (category: Category) => {
    const isArchiving = category.status === "active";

    const confirmed = window.confirm(
      isArchiving
        ? `¿Deseas archivar la categoría "${category.name}"?`
        : `¿Deseas reactivar la categoría "${category.name}"?`
    );

    if (!confirmed) return;

    try {
      setCategoryActionId(category.id);
      setError("");

      const response = await fetch(
        `/api/v1/categories/${category.id}`,
        {
          method: "PATCH",
          credentials: "include",
          headers: {
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            status: isArchiving ? "archived" : "active",
          }),
        }
      );

      const result = await response.json();

      if (!response.ok || !result.success) {
        throw new Error(
          result.message || "No se pudo actualizar la categoría."
        );
      }

      refreshCategories();
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Ocurrió un error inesperado."
      );
    } finally {
      setCategoryActionId(null);
    }
  };

  if (isWorkspaceLoading) {
    return (
      <section className={styles.container}>
        <div className={styles.state} role="status">
          Cargando workspace...
        </div>
      </section>
    );
  }

  if (!workspaceId) {
    return (
      <section className={styles.container}>
        <div className={styles.state}>
          No hay un workspace activo.
        </div>
      </section>
    );
  }

  return (
    <section className={styles.container}>
      <header className={styles.header}>
        <div>
          <p className={styles.eyebrow}>Finanzas</p>
          <h1>Categorías</h1>
          <p className={styles.subtitle}>
            Organiza tus ingresos y gastos para llevar un mejor control
            de tus finanzas.
          </p>
        </div>

        <Button
          type="button"
          variant="primary"
          onClick={() => setCreateModalOpen(true)}
          leftIcon={<span aria-hidden="true">＋</span>}
        >
          Nueva categoría
        </Button>
      </header>

      <div className={styles.summary}>
        <article className={styles.summaryCard}>
          <span className={styles.summaryLabel}>Ingresos</span>
          <strong>{incomeCount}</strong>
          <span className={styles.summaryDescription}>
            Categorías y subcategorías
          </span>
        </article>

        <article className={styles.summaryCard}>
          <span className={styles.summaryLabel}>Gastos</span>
          <strong>{expenseCount}</strong>
          <span className={styles.summaryDescription}>
            Categorías y subcategorías
          </span>
        </article>
      </div>

      <div className={styles.toolbar}>
        <div className={styles.tabs} role="group" aria-label="Tipo de categoría">
          <button
            type="button"
            className={tab === "expense" ? styles.activeTab : styles.tab}
            onClick={() => setTab("expense")}
            aria-pressed={tab === "expense"}
          >
            Gastos
            <span>{expenseCount}</span>
          </button>

          <button
            type="button"
            className={tab === "income" ? styles.activeTab : styles.tab}
            onClick={() => setTab("income")}
            aria-pressed={tab === "income"}
          >
            Ingresos
            <span>{incomeCount}</span>
          </button>
        </div>

        <label className={styles.search}>
          <Search size={20} aria-hidden="true" />
          <input
            type="search"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            placeholder="Buscar categoría..."
            aria-label="Buscar categoría"
          />
        </label>
      </div>

      <label className={styles.archivedFilter}>
        <input
          type="checkbox"
          checked={includeArchived}
          onChange={(event) => setIncludeArchived(event.target.checked)}
        />
        Mostrar categorías archivadas
      </label>

      {error ? (
        <div className={styles.error} role="alert">
          <p>{error}</p>
          <Button type="button" onClick={refreshCategories}>
            Reintentar
          </Button>
        </div>
      ) : loading ? (
        <div className={styles.state} role="status">
          Cargando categorías...
        </div>
      ) : filteredCategories.length === 0 ? (
        <div className={styles.empty}>
          <span className={styles.emptyIcon} aria-hidden="true">
            ▤
          </span>

          <h2>
            {search
              ? "No se encontraron categorías"
              : `Aún no tienes categorías de ${tab === "income" ? "ingresos" : "gastos"}`}
          </h2>

          <p>
            {search
              ? "Prueba con otro nombre de búsqueda."
              : "Las categorías te ayudarán a organizar tus movimientos financieros."}
          </p>
        </div>
      ) : (
        <div className={styles.categories}>
          {filteredCategories.map((category) => (
            <CategoryItem
              key={category.id}
              category={category}
              onEdit={setEditingCategory}
              onToggleStatus={handleToggleStatus}
              actionDisabled={categoryActionId === category.id}
            />
          ))}
        </div>
      )}

      {createModalOpen && (
        <Modal
          isOpen={createModalOpen}
          onClose={closeCreateModal}
          title="Nueva categoría"
          size="lg"
        >
          <CategoryForm
            categories={[...income, ...expense]}
            onClose={closeCreateModal}
            onSuccess={handleCreateSuccess}
          />
        </Modal>
      )}

      {editingCategory && (
        <Modal
          isOpen={Boolean(editingCategory)}
          onClose={() => setEditingCategory(null)}
          title="Editar categoría"
          size="lg"
        >
          <CategoryForm
            categories={[...income, ...expense]}
            category={editingCategory}
            onClose={() => setEditingCategory(null)}
            onSuccess={handleEditSuccess}
          />
        </Modal>
      )}
    </section>
  );
}


interface CategoryItemProps {
  category: Category;
  onEdit: (category: Category) => void;
  onToggleStatus: (category: Category) => void;
  actionDisabled: boolean;
}

function CategoryItem({
  category,
  onEdit,
  onToggleStatus,
  actionDisabled,
}: CategoryItemProps) {
  const isActive = category.status === "active";

  return (
    <article className={styles.category}>
      <div className={styles.categoryMain}>
        <span
          className={styles.categoryIcon}
          style={{
            backgroundColor: `${category.color}20`,
            color: category.color,
          }}
          title={category.icon}
        >
          <CategoryIcon
            name={category.icon}
            color={category.color}
            size={20}
          />
        </span>

        <div className={styles.categoryInfo}>
          <strong>{category.name}</strong>

          <div className={styles.categoryMeta}>
            <span
              className={
                isActive
                  ? styles.activeStatus
                  : styles.archivedStatus
              }
            >
              {isActive ? "Activa" : "Archivada"}
            </span>

            {category.children.length > 0 && (
              <span>
                {category.children.length}{" "}
                {category.children.length === 1
                  ? "subcategoría"
                  : "subcategorías"}
              </span>
            )}
          </div>
        </div>

        <div className={styles.categoryActions}>
          <button
            type="button"
            onClick={() => onEdit(category)}
            disabled={actionDisabled}
            title="Editar categoría"
            aria-label={`Editar ${category.name}`}
            className={styles.categoryAction}
          >
            <Pencil size={17} />
          </button>

          <button
            type="button"
            onClick={() => onToggleStatus(category)}
            disabled={actionDisabled}
            title={isActive ? "Archivar categoría" : "Reactivar categoría"}
            aria-label={
              isActive
                ? `Archivar ${category.name}`
                : `Reactivar ${category.name}`
            }
            className={styles.categoryAction}
          >
            {isActive ? (
              <Archive size={17} />
            ) : (
              <ArchiveRestore size={17} />
            )}
          </button>
        </div>
      </div>

      {category.children.length > 0 && (
        <div className={styles.children}>
          {category.children.map((child) => (
            <CategoryItem
              key={child.id}
              category={child}
              onEdit={onEdit}
              onToggleStatus={onToggleStatus}
              actionDisabled={actionDisabled}
            />
          ))}
        </div>
      )}
    </article>
  );
}
