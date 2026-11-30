import React, { useState, useRef, useEffect, useMemo } from 'react';
import { ChevronDown, Search, X, Check } from 'lucide-react';
import { filterSearchableOptions } from '../utils/hospitalUtils';
import './SearchableSelect.css';

export default function SearchableSelect({
  id,
  options = [],
  value = '',
  onChange,
  placeholder = '-- Select --',
  searchPlaceholder = 'Search...',
  emptyMessage = 'No matching results found',
  required = false,
  disabled = false,
  allowClear = false,
  ariaLabel
}) {
  const [isOpen, setIsOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [highlightedIdx, setHighlightedIdx] = useState(0);

  const containerRef = useRef(null);
  const searchInputRef = useRef(null);

  const selectedOption = useMemo(
    () => options.find((opt) => String(opt.value) === String(value)) || null,
    [options, value]
  );

  const filteredOptions = useMemo(
    () => filterSearchableOptions(options, query),
    [options, query]
  );

  // Close when clicking outside the component
  useEffect(() => {
    if (!isOpen) return undefined;
    const handleOutsideClick = (event) => {
      if (containerRef.current && !containerRef.current.contains(event.target)) {
        setIsOpen(false);
        setQuery('');
      }
    };
    document.addEventListener('mousedown', handleOutsideClick);
    return () => document.removeEventListener('mousedown', handleOutsideClick);
  }, [isOpen]);

  // Focus embedded search box as soon as dropdown opens
  useEffect(() => {
    if (isOpen && searchInputRef.current) {
      searchInputRef.current.focus();
    }
  }, [isOpen]);

  const handleToggle = () => {
    if (disabled) return;
    setIsOpen((prev) => {
      const next = !prev;
      if (next) {
        setQuery('');
        setHighlightedIdx(0);
      }
      return next;
    });
  };

  const handleSelect = (optValue) => {
    if (typeof onChange === 'function') {
      onChange(optValue);
    }
    setIsOpen(false);
    setQuery('');
  };

  const handleKeyDown = (e) => {
    if (e.key === 'Escape') {
      e.preventDefault();
      setIsOpen(false);
      setQuery('');
      return;
    }
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setHighlightedIdx((prev) => Math.min(prev + 1, Math.max(0, filteredOptions.length - 1)));
      return;
    }
    if (e.key === 'ArrowUp') {
      e.preventDefault();
      setHighlightedIdx((prev) => Math.max(0, prev - 1));
      return;
    }
    if (e.key === 'Enter' && isOpen) {
      e.preventDefault();
      const target = filteredOptions[highlightedIdx];
      if (target && !target.disabled) {
        handleSelect(target.value);
      }
    }
  };

  return (
    <div
      ref={containerRef}
      className={`searchable-select-wrapper ${isOpen ? 'is-open' : ''} ${disabled ? 'is-disabled' : ''}`}
      onKeyDown={handleKeyDown}
    >
      {/* Hidden input preserves native HTML5 required validation */}
      {required && (
        <input
          type="text"
          tabIndex={-1}
          required
          value={value ?? ''}
          onChange={() => {}}
          aria-hidden="true"
          className="searchable-select-native-guard"
        />
      )}

      <button
        id={id}
        type="button"
        disabled={disabled}
        aria-haspopup="listbox"
        aria-expanded={isOpen}
        aria-label={ariaLabel || placeholder}
        className="form-input searchable-select-trigger"
        onClick={handleToggle}
      >
        <span className={`searchable-select-value ${selectedOption ? '' : 'is-placeholder'}`}>
          {selectedOption ? selectedOption.label : placeholder}
        </span>
        <span className="searchable-select-icons">
          {allowClear && selectedOption && !disabled && (
            <span
              role="button"
              tabIndex={-1}
              title="Clear selection"
              className="searchable-select-clear"
              onClick={(e) => {
                e.stopPropagation();
                handleSelect('');
              }}
            >
              <X size={13} />
            </span>
          )}
          <ChevronDown size={15} className={`searchable-select-chevron ${isOpen ? 'rotated' : ''}`} />
        </span>
      </button>

      {isOpen && (
        <div className="searchable-select-popover" role="listbox">
          <div className="searchable-select-search-box">
            <Search size={14} className="searchable-select-search-icon" />
            <input
              ref={searchInputRef}
              type="text"
              className="searchable-select-search-input"
              placeholder={searchPlaceholder}
              value={query}
              onChange={(e) => {
                setQuery(e.target.value);
                setHighlightedIdx(0);
              }}
              onClick={(e) => e.stopPropagation()}
            />
            {query && (
              <button
                type="button"
                className="searchable-select-clear-query"
                onClick={(e) => {
                  e.stopPropagation();
                  setQuery('');
                  setHighlightedIdx(0);
                  searchInputRef.current?.focus();
                }}
                title="Clear search"
              >
                <X size={13} />
              </button>
            )}
          </div>

          <div className="searchable-select-list">
            {!required && (
              <button
                type="button"
                className={`searchable-select-option ${!selectedOption ? 'is-selected' : ''}`}
                onClick={() => handleSelect('')}
              >
                <span className="searchable-select-option-label is-placeholder">{placeholder}</span>
                {!selectedOption && <Check size={14} />}
              </button>
            )}

            {filteredOptions.length === 0 ? (
              <div className="searchable-select-empty">{emptyMessage}</div>
            ) : (
              filteredOptions.map((opt, idx) => {
                const isSelected = String(opt.value) === String(value);
                const isHighlighted = idx === highlightedIdx;
                return (
                  <button
                    key={`${opt.value}-${idx}`}
                    type="button"
                    role="option"
                    aria-selected={isSelected}
                    disabled={opt.disabled}
                    className={`searchable-select-option ${isSelected ? 'is-selected' : ''} ${isHighlighted ? 'is-highlighted' : ''}`}
                    onMouseEnter={() => setHighlightedIdx(idx)}
                    onClick={() => handleSelect(opt.value)}
                  >
                    <span className="searchable-select-option-label">{opt.label}</span>
                    {isSelected && <Check size={14} />}
                  </button>
                );
              })
            )}
          </div>
        </div>
      )}
    </div>
  );
}
