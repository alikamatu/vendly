import { api } from './index';

export interface CatalogChild {
  id: string;
  name: string;
  slug: string;
  size_scheme: string | null;
  has_dimensions: boolean;
}

export interface CatalogParent {
  id: string;
  name: string;
  slug: string;
  size_scheme: string | null;
  has_dimensions: boolean;
  children: CatalogChild[];
}

export interface CatalogAttributeDef {
  id: string;
  key: string;
  name: string;
  type: 'text' | 'number' | 'select' | 'multi_select' | 'boolean';
  options?: string[] | null;
  unit?: string | null;
  is_required: boolean;
  is_filterable: boolean;
}

export interface CatalogSchema {
  id: string;
  name: string;
  slug: string;
  parent: { id: string; name: string; slug: string | null } | null;
  size_scheme: string;
  sizes: string[];
  has_dimensions: boolean;
  attributes: CatalogAttributeDef[];
}

export interface SizeStockRow {
  size_label: string;
  quantity: string;
}

export const catalogApi = {
  async tree(): Promise<CatalogParent[]> {
    const res = await api.get<CatalogParent[]>('/categories/tree');
    return res.data;
  },
  async schema(id: string): Promise<CatalogSchema> {
    const res = await api.get<CatalogSchema>(`/categories/${id}/schema`);
    return res.data;
  },
};
