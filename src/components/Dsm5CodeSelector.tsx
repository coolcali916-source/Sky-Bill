import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ChevronDown, Search, X } from 'lucide-react';
import { DEFAULT_DSM5_CATALOG, findDsm5Entry, normalizeDsm5Code } from '../shared/dsm5Catalog.ts';
import type { Dsm5CodeEntry } from '../types/skybill.ts';

interface Dsm5CodeSelectorProps {
  value: string;
  onChange: (code: string, matchedEntry?: Dsm5CodeEntry) => void;
  dsm5Codes: Dsm5CodeEntry[];
  label?: string;
  placeholder?: string;
  compact?: boolean;
}

export function Dsm5CodeSelector({
  value,
  onChange,
  dsm5Codes,
  label,
  placeholder = 'Search DSM-5 / ICD-10 (e.g. F43.12, PTSD)...',
  compact = false,
}: Dsm5CodeSelectorProps) {
  const catalog = dsm5Codes.length > 0 ? dsm5Codes : DEFAULT_DSM5_CATALOG;
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const containerRef = useRef<HTMLDivElement | null>(null);

  const matched = useMemo(() => findDsm5Entry(value, catalog), [value, catalog]);

  useEffect(() => {
    const handleOutsideClick = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    document.addEventListener('mousedown', handleOutsideClick);
    return () => document.removeEventListener('mousedown', handleOutsideClick);
  }, []);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return catalog.slice(0, 24);
    return catalog
      .filter(
        (item) =>
          item.code.toLowerCase().includes(q) ||
          item.dsm5Label.toLowerCase().includes(q) ||
          item.category.toLowerCase().includes(q) ||
          item.modality.toLowerCase().includes(q)
      )
      .slice(0, 24);
  }, [catalog, query]);

  const handleInputChange = (nextRaw: string) => {
    const normalized = nextRaw.toUpperCase();
    setQuery(nextRaw);
    setOpen(true);
    const exact = findDsm5Entry(normalized, catalog);
    onChange(normalized, exact);
  };

  const handleSelectEntry = (entry: Dsm5CodeEntry) => {
    onChange(entry.code, entry);
    setQuery('');
    setOpen(false);
  };

  const handleClear = () => {
    onChange('', undefined);
    setQuery('');
    setOpen(false);
  };

  return (
    <div ref={containerRef} className="relative">
      {label && (
        <label className="block text-xs font-medium text-slate-700 mb-1">{label}</label>
      )}
      <div className="relative flex items-center">
        <input
          type="text"
          value={open && query ? query : value}
          onFocus={() => {
            setQuery(value);
            setOpen(true);
          }}
          onChange={(e) => handleInputChange(e.target.value)}
          placeholder={placeholder}
          className={`w-full pr-12 pl-2.5 ${
            compact ? 'py-1.5 text-xs' : 'py-1.5 text-xs'
          } font-mono bg-white border border-slate-300 rounded focus:outline-none focus:border-[#0369A1]`}
        />
        <div className="absolute right-1.5 flex items-center gap-0.5">
          {value && (
            <button
              type="button"
              onClick={handleClear}
              aria-label="Clear DSM-5 code"
              className="p-0.5 text-slate-400 hover:text-slate-700"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}
          <button
            type="button"
            onClick={() => {
              setQuery('');
              setOpen((prev) => !prev);
            }}
            aria-label="Browse DSM-5 codes"
            className="p-0.5 text-slate-400 hover:text-slate-700"
          >
            <ChevronDown className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {matched ? (
        <p
          className="text-[11px] text-slate-600 mt-1 truncate"
          title={`${matched.code} — ${matched.dsm5Label} (${matched.category})`}
        >
          <span className="font-medium text-slate-800">{matched.dsm5Label}</span>
        </p>
      ) : value.trim() ? (
        <p className="text-[11px] text-slate-500 mt-1 truncate">
          Custom DSM-5 / ICD-10 code ({normalizeDsm5Code(value)})
        </p>
      ) : null}

      {open && (
        <div className="absolute z-40 mt-1 w-80 max-w-[90vw] bg-white border border-slate-200 rounded-md shadow-lg overflow-hidden">
          <div className="px-2.5 py-2 border-b border-slate-200 bg-slate-50 flex items-center gap-1.5">
            <Search className="w-3.5 h-3.5 text-slate-400 shrink-0" />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Filter DSM-5 by code, PTSD, MDD, anxiety..."
              className="w-full text-xs bg-transparent focus:outline-none text-slate-800"
            />
          </div>
          <div className="max-h-60 overflow-y-auto divide-y divide-slate-100">
            {filtered.length === 0 ? (
              <div className="px-3 py-3 text-xs text-slate-500">
                No catalog match. Press Enter or keep typing to use{' '}
                <span className="font-mono font-semibold text-slate-800">
                  {normalizeDsm5Code(query || value)}
                </span>{' '}
                as a custom code.
              </div>
            ) : (
              filtered.map((entry) => (
                <button
                  key={entry.code}
                  type="button"
                  onMouseDown={(e) => {
                    e.preventDefault();
                    handleSelectEntry(entry);
                  }}
                  className={`w-full text-left px-3 py-2 hover:bg-sky-50/70 transition-colors ${
                    normalizeDsm5Code(value) === entry.code ? 'bg-sky-50' : ''
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-mono text-xs font-semibold text-[#0369A1]">
                      {entry.code}
                    </span>
                    <span className="text-[10px] text-slate-500 truncate">{entry.category}</span>
                  </div>
                  <div className="text-xs text-slate-800 leading-snug mt-0.5">
                    {entry.dsm5Label}
                  </div>
                  <div className="text-[10px] text-slate-500 truncate mt-0.5">
                    {entry.modality} · {entry.measurementTool}
                  </div>
                </button>
              ))
            )}
          </div>
        </div>
      )}
    </div>
  );
}
