"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { Search, X } from "lucide-react";
import { ProductResponse } from "../lib/api";

export function ProductPicker({ products, categoryNames, value, onChange, label = "Search items", categoryOptions, brandOptions, searchProducts, onSelectedProduct }: {
  products: ProductResponse[];
  categoryNames: Record<string, string>;
  value: string;
  onChange: (productId: string) => void;
  label?: string;
  categoryOptions?: { id: string; name: string }[];
  brandOptions?: string[];
  searchProducts?: (query: string, categoryId: string, brand: string) => Promise<ProductResponse[]>;
  onSelectedProduct?: (product: ProductResponse) => void;
}) {
  const [query, setQuery] = useState("");
  const [category, setCategory] = useState("");
  const [brand, setBrand] = useState("");
  const [open, setOpen] = useState(false);
  const [remoteResults, setRemoteResults] = useState<ProductResponse[]>(products);
  const [searching, setSearching] = useState(false);
  const [searchFailed, setSearchFailed] = useState(false);
  const pickerRef = useRef<HTMLDivElement>(null);
  const categories = useMemo(() => categoryOptions ?? [...new Map(products.map(product => [product.categoryId, categoryNames[product.categoryId] || "Uncategorised"] as const)).entries()].map(([id, name]) => ({ id, name })).sort((a, b) => a.name.localeCompare(b.name)), [products, categoryNames, categoryOptions]);
  const brands = useMemo(() => brandOptions ?? [...new Set(products.map(product => product.brand.trim()).filter(Boolean))].sort((a, b) => a.localeCompare(b)), [products, brandOptions]);
  const selected = [...products, ...remoteResults].find(product => product.id === value);
  useEffect(() => { setRemoteResults(current => [...products, ...current.filter(item => !products.some(product => product.id === item.id))]); }, [products]);
  const matches = useMemo(() => {
    const needle = query.trim().toLocaleLowerCase();
    const source = searchProducts ? remoteResults : products;
    return source.filter(product => (!category || product.categoryId === category) && (!brand || product.brand.trim() === brand) && (!needle || `${product.name} ${product.brand} ${product.sku} ${product.size} ${product.type}`.toLocaleLowerCase().includes(needle))).slice(0, 10);
  }, [products, remoteResults, query, category, brand, searchProducts]);
  useEffect(() => {
    if (!open || !searchProducts) return;
    let cancelled = false;
    setSearching(true); setSearchFailed(false);
    const timer = setTimeout(() => {
      void searchProducts(query.trim(), category, brand).then(rows => { if (!cancelled) setRemoteResults(rows); }).catch(() => { if (!cancelled) { setRemoteResults([]); setSearchFailed(true); } }).finally(() => { if (!cancelled) setSearching(false); });
    }, 160);
    return () => { cancelled = true; clearTimeout(timer); };
  }, [open, query, category, brand, searchProducts]);
  useEffect(() => {
    if (!open) return;
    const onPointerDown = (event: PointerEvent) => { if (!pickerRef.current?.contains(event.target as Node)) setOpen(false); };
    const onKeyDown = (event: KeyboardEvent) => { if (event.key === "Escape") setOpen(false); };
    document.addEventListener("pointerdown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => { document.removeEventListener("pointerdown", onPointerDown); document.removeEventListener("keydown", onKeyDown); };
  }, [open]);

  return <div className="product-picker" ref={pickerRef}>
    <label className="product-picker-search"><Search size={17} aria-hidden="true"/><input aria-label={label} type="search" autoComplete="off" placeholder="Search item name, brand or SKU…" value={query} onFocus={() => setOpen(true)} onChange={event => { setQuery(event.target.value); onChange(""); setOpen(true); }}/>{query && <button type="button" aria-label="Clear item search" onClick={() => { setQuery(""); setOpen(true); }}><X size={16}/></button>}</label>
    <div className="product-picker-filters">
      <label><span>Category</span><select aria-label="Filter items by category" value={category} onFocus={() => setOpen(true)} onChange={event => { setCategory(event.target.value); setOpen(true); }}><option value="">All categories</option>{categories.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}</select></label>
      <label><span>Brand</span><select aria-label="Filter items by brand" value={brand} onFocus={() => setOpen(true)} onChange={event => { setBrand(event.target.value); setOpen(true); }}><option value="">All brands</option>{brands.map(name => <option key={name} value={name}>{name}</option>)}</select></label>
    </div>
    {selected && <div className="product-picker-selected"><span><strong>{selected.name}</strong><small>{[selected.brand, selected.size, selected.unitOfMeasure].filter(Boolean).join(" · ") || selected.sku}</small></span><button type="button" onClick={() => { onChange(""); setQuery(""); setOpen(true); }}>Change</button></div>}
    {open && <div className="product-picker-results" role="listbox" aria-label="Matching items">
      {matches.length ? matches.map(product => <button type="button" role="option" aria-selected={product.id === value} key={product.id} onClick={() => { onChange(product.id); onSelectedProduct?.(product); setQuery(""); setOpen(false); }}>
        <span><strong>{product.name}</strong><small>{[product.brand, product.size, categoryNames[product.categoryId] || "Uncategorised", product.unitOfMeasure].filter(Boolean).join(" · ")}</small></span><small>{product.sku}</small>
      </button>) : <p>{searching ? "Searching items…" : searchFailed ? "Item search failed. Try again." : "No items match. Change the search or filters."}</p>}
    </div>}
  </div>;
}
