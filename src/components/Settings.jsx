import React, { useState, useEffect } from 'react';
import Swal from 'sweetalert2';
import { db } from '../lib/supabase';
import { rbacService } from '../lib/rbacService';
import { 
    exportDatabaseSql, 
    ALL_EXPORT_TABLES 
} from '../utils/sqlExporter';
import {
    FONT_SCALE_MIN,
    FONT_SCALE_MAX,
    FONT_SCALE_STEP,
    BRIGHTNESS_MIN,
    BRIGHTNESS_MAX,
    BRIGHTNESS_STEP,
    DEFAULT_DISPLAY_PREFS,
    DISPLAY_PREFS_EVENT,
    loadDisplayPreferences,
    saveDisplayPreferences
} from '../utils/displayPreferences';
import './Management.css';

const Settings = ({ onUpdate, activeFacility, currentRole, session, onFacilityUpdate }) => {
    const sessionUser = session || db.getSession();
    const userRole = rbacService.normalizeRole(currentRole || sessionUser?.role);
    const isSuperAdmin = userRole === 'super_admin';
    const isFacilityAdmin = userRole === 'facility_admin';
    const canToggleMPPR = isSuperAdmin || isFacilityAdmin;

    const [settings, setSettings] = useState({
        facility_name: 'Naples Surgery Center',
        facility_address: '123 Medical Blvd',
        facility_city: 'Naples',
        facility_state: 'FL',
        facility_zip: '34102',
        facility_phone: '(555) 123-4567',
        tax_id: '59-1234567',
        npi: '1234567890',
        apply_medicare_mppr: false,
        ai_allowed_email: '', // Restrict usage to this email
        light_sidebar_color: '#0f172a',
        light_bg_color: '#f8fafc',
        light_text_color: '#0f172a',
        light_label_color: '#475569',
        light_portal_color: '#ffffff',
        dark_sidebar_color: '#090e17',
        dark_bg_color: '#0f172a',
        dark_text_color: '#f8fafc',
        dark_label_color: '#94a3b8',
        dark_portal_color: '#1e293b'
    });
    const [initialFacilityMppr, setInitialFacilityMppr] = useState(false);
    const [facilityDetails, setFacilityDetails] = useState(null);
    const [loading, setLoading] = useState(true);
    const [saving, setSaving] = useState(false);
    const [displayPrefs, setDisplayPrefs] = useState(() => loadDisplayPreferences());

    useEffect(() => {
        const handleDisplayPrefsUpdated = (event) => {
            const next = event?.detail || loadDisplayPreferences();
            setDisplayPrefs((prev) => (
                prev.fontScale === next.fontScale && prev.brightness === next.brightness
                    ? prev
                    : { fontScale: next.fontScale, brightness: next.brightness }
            ));
        };
        window.addEventListener(DISPLAY_PREFS_EVENT, handleDisplayPrefsUpdated);
        return () => window.removeEventListener(DISPLAY_PREFS_EVENT, handleDisplayPrefsUpdated);
    }, []);

    const updateDisplayPreference = (patch) => {
        const saved = saveDisplayPreferences({ ...displayPrefs, ...patch });
        setDisplayPrefs(saved);
    };

    const loadSettings = async () => {
        try {
            setLoading(true);

            // 1. Resolve active facility from props or storage
            const targetFac = activeFacility || db.getActiveFacility();
            let matchedFac = null;
            if (targetFac?.id) {
                try {
                    const facilities = await db.getFacilities();
                    matchedFac = (facilities || []).find(f => f.id === targetFac.id) || null;
                } catch (facErr) {
                    console.warn('Failed to fetch facilities list:', facErr);
                }
            }

            const currentFacilityMppr = matchedFac 
                ? Boolean(matchedFac.apply_medicare_mppr) 
                : Boolean(targetFac?.apply_medicare_mppr);
            setInitialFacilityMppr(currentFacilityMppr);
            setFacilityDetails(matchedFac || targetFac);

            // 2. Load general non-tenancy settings
            const data = await db.getSettings();
            
            // Load local AI config for email just in case it's not in DB
            const localAI = {
                ai_allowed_email: localStorage.getItem('ai_allowed_email') || '',
                light_sidebar_color: localStorage.getItem('light_sidebar_color') || '#0f172a',
                light_bg_color: localStorage.getItem('light_bg_color') || '#f8fafc',
                light_text_color: localStorage.getItem('light_text_color') || '#0f172a',
                light_label_color: localStorage.getItem('light_label_color') || '#475569',
                light_portal_color: localStorage.getItem('light_portal_color') || '#ffffff',
                dark_sidebar_color: localStorage.getItem('dark_sidebar_color') || '#090e17',
                dark_bg_color: localStorage.getItem('dark_bg_color') || '#0f172a',
                dark_text_color: localStorage.getItem('dark_text_color') || '#f8fafc',
                dark_label_color: localStorage.getItem('dark_label_color') || '#94a3b8',
                dark_portal_color: localStorage.getItem('dark_portal_color') || '#1e293b'
            };

            const baseData = data || {};
            setSettings({
                ...baseData,
                ...localAI,
                facility_name: matchedFac?.name || targetFac?.name || baseData.facility_name || 'Naples Surgery Center',
                facility_address: matchedFac?.address || targetFac?.address || baseData.facility_address || '',
                facility_city: matchedFac?.city || targetFac?.city || baseData.facility_city || '',
                facility_state: matchedFac?.state || targetFac?.state || baseData.facility_state || '',
                facility_zip: matchedFac?.zip || targetFac?.zip || baseData.facility_zip || '',
                facility_phone: matchedFac?.phone || targetFac?.phone || baseData.facility_phone || '',
                tax_id: matchedFac?.tax_id || targetFac?.tax_id || baseData.tax_id || '',
                npi: matchedFac?.npi || targetFac?.npi || baseData.npi || '',
                apply_medicare_mppr: currentFacilityMppr
            });
        } catch (error) {
            console.error('Error loading settings:', error);
            Swal.fire('Error', 'Failed to load settings', 'error');
        } finally {
            setLoading(false);
        }
    };

    useEffect(() => {
        const timer = setTimeout(() => {
            loadSettings();
        }, 0);
        return () => clearTimeout(timer);
    }, [activeFacility?.id, userRole]);

    const handleChange = (e) => {
        const { name, value, type, checked } = e.target;
        if (name === 'apply_medicare_mppr' && !canToggleMPPR) {
            Swal.fire({
                icon: 'warning',
                title: 'Permission Denied',
                text: 'Only Super Administrators and Facility Administrators can toggle MPPR configuration.'
            });
            return;
        }
        setSettings(prev => ({
            ...prev,
            [name]: type === 'checkbox' ? checked : value
        }));
    };

    const isValidHex = (val) => /^#[0-9A-Fa-f]{6}$/.test(val || '');

    const COLOR_PRESETS = {
        modernMedical: {
            name: 'Modern Medical Executive (Recommended)',
            light_sidebar_color: '#0f172a',
            light_bg_color: '#f8fafc',
            light_portal_color: '#ffffff',
            light_text_color: '#0f172a',
            light_label_color: '#475569',
            dark_sidebar_color: '#090e17',
            dark_bg_color: '#0f172a',
            dark_portal_color: '#1e293b',
            dark_text_color: '#f8fafc',
            dark_label_color: '#94a3b8'
        },
        surgicalMinimalist: {
            name: 'Surgical Minimalist',
            light_sidebar_color: '#ffffff',
            light_bg_color: '#f1f5f9',
            light_portal_color: '#ffffff',
            light_text_color: '#020617',
            light_label_color: '#64748b',
            dark_sidebar_color: '#0b0f19',
            dark_bg_color: '#111827',
            dark_portal_color: '#1f2937',
            dark_text_color: '#f9fafb',
            dark_label_color: '#9ca3af'
        },
        emeraldClinical: {
            name: 'White & Emerald Clinical',
            light_sidebar_color: '#064e3b',
            light_bg_color: '#f0fdf4',
            light_portal_color: '#ffffff',
            light_text_color: '#0f172a',
            light_label_color: '#33534b',
            dark_sidebar_color: '#022c22',
            dark_bg_color: '#06231c',
            dark_portal_color: '#0f382e',
            dark_text_color: '#f0fdf4',
            dark_label_color: '#a7f3d0'
        }
    };

    const applyColorPreset = (presetKey) => {
        const preset = COLOR_PRESETS[presetKey];
        if (!preset) return;

        const { name: _name, ...colors } = preset;
        setSettings(prev => ({
            ...prev,
            ...colors
        }));

        Object.entries(colors).forEach(([key, val]) => {
            localStorage.setItem(key, val);
        });
        window.dispatchEvent(new Event('theme-updated'));

        Swal.fire({
            icon: 'success',
            title: 'Preset Applied',
            text: `Applied "${preset.name}" palette across both light and dark themes.`,
            timer: 2000,
            showConfirmButton: false
        });
    };

    const resetThemeDefaults = () => {
        applyColorPreset('modernMedical');
    };

    const handleSave = async (e) => {
        e.preventDefault();

        // RBAC Enforcement: If unauthorized user changed apply_medicare_mppr, reject
        if (settings.apply_medicare_mppr !== initialFacilityMppr && !canToggleMPPR) {
            Swal.fire({
                icon: 'error',
                title: 'Access Denied',
                text: `Your user role (${userRole}) is not authorized to modify facility financial MPPR configuration.`
            });
            return;
        }

        try {
            setSaving(true);

            const targetFacId = activeFacility?.id || facilityDetails?.id || db.getActiveFacility()?.id;

            // 1. Authoritative update of facility in PostgreSQL via RPC
            if (targetFacId && canToggleMPPR) {
                const facUpdates = {
                    name: settings.facility_name,
                    address: settings.facility_address,
                    city: settings.facility_city,
                    state: settings.facility_state,
                    zip: settings.facility_zip,
                    phone: settings.facility_phone,
                    tax_id: settings.tax_id,
                    npi: settings.npi,
                    apply_medicare_mppr: Boolean(settings.apply_medicare_mppr)
                };
                const updatedFacResult = await db.updateFacility(targetFacId, facUpdates);
                
                // Update local active facility cache
                const activeFacObj = db.getActiveFacility();
                if (activeFacObj && activeFacObj.id === targetFacId) {
                    const mergedFac = {
                        ...activeFacObj,
                        ...facUpdates,
                        ...(updatedFacResult || {})
                    };
                    db.setActiveFacility(mergedFac);
                    if (onFacilityUpdate) onFacilityUpdate(mergedFac);
                }
                setInitialFacilityMppr(Boolean(settings.apply_medicare_mppr));
            }

            // 2. Separate AI settings to store locally to prevent Supabase schema errors for email
            const { id: _id, ai_allowed_email, light_sidebar_color, light_bg_color, light_text_color, light_label_color, light_portal_color, dark_sidebar_color, dark_bg_color, dark_text_color, dark_label_color, dark_portal_color, ...settingsToUpdate } = settings;

            // Save local settings
            if (ai_allowed_email !== undefined) localStorage.setItem('ai_allowed_email', ai_allowed_email);
            if (light_sidebar_color) localStorage.setItem('light_sidebar_color', light_sidebar_color);
            if (light_bg_color) localStorage.setItem('light_bg_color', light_bg_color);
            if (light_text_color) localStorage.setItem('light_text_color', light_text_color);
            if (light_label_color) localStorage.setItem('light_label_color', light_label_color);
            if (light_portal_color) localStorage.setItem('light_portal_color', light_portal_color);
            if (dark_sidebar_color) localStorage.setItem('dark_sidebar_color', dark_sidebar_color);
            if (dark_bg_color) localStorage.setItem('dark_bg_color', dark_bg_color);
            if (dark_text_color) localStorage.setItem('dark_text_color', dark_text_color);
            if (dark_label_color) localStorage.setItem('dark_label_color', dark_label_color);
            if (dark_portal_color) localStorage.setItem('dark_portal_color', dark_portal_color);

            // Dispatch theme update event
            window.dispatchEvent(new Event('theme-updated'));

            // Ensure deprecated gemini_api_key is never sent to public.settings
            delete settingsToUpdate.gemini_api_key;

            await db.updateSettings(settingsToUpdate);

            // Refresh global state
            if (onUpdate) await onUpdate();

            Swal.fire({
                icon: 'success',
                title: 'Settings Saved',
                text: 'Facility settings and financial configuration have been updated successfully',
                timer: 2000,
                showConfirmButton: false
            });
        } catch (error) {
            console.error('Error saving settings:', error);
            Swal.fire('Error', 'Failed to save settings: ' + (error.message || 'Unknown error'), 'error');
        } finally {
            setSaving(false);
        }
    };

    const [exportingSql, setExportingSql] = useState(false);

    const handleExportSql = async () => {
        setExportingSql(true);
        Swal.fire({
            title: 'Generating Database SQL Dump',
            html: 'Connecting to database and compiling complete SQL statements...<br/><br/><div id="swal2-html-progress" style="color: var(--text-secondary); font-size: 0.9rem;">Initializing full database dump...</div><br/><div class="spinner"></div>',
            allowOutsideClick: false,
            showConfirmButton: false,
            willOpen: () => {
                Swal.showLoading();
            }
        });

        try {
            const { totalRecords, tableStats, tables, totalCatalogTables, filename, skippedTables } = await exportDatabaseSql({
                scope: 'full',
                tables: ALL_EXPORT_TABLES,
                facilityId: db.getActiveFacility()?.id || null,
                onProgress: (tbl, current, total) => {
                    const el = document.getElementById('swal2-html-progress');
                    if (el) {
                        el.textContent = '';
                        el.append('Extracting table ');
                        const b = document.createElement('b');
                        b.textContent = String(tbl);
                        el.append(b, ` (${current}/${total})...`);
                    }
                }
            });

            const processedCount = totalCatalogTables || (tables ? tables.length : ALL_EXPORT_TABLES.length);
            const exportedCount = Object.keys(tableStats).length;

            Swal.fire({
                icon: 'success',
                title: 'SQL File Downloaded!',
                html: `Successfully compiled and downloaded <code>${filename}</code>.<br/><br/>
                    <b>Total Records:</b> ${totalRecords.toLocaleString()}<br/>
                    <b>Database Tables Processed:</b> ${processedCount}<br/>
                    <b>Tables with Exported Data:</b> ${exportedCount}
                    ${skippedTables && skippedTables.length > 0 ? `<br/><small style="color: var(--text-secondary); margin-top: 0.5rem; display: inline-block;">(${skippedTables.length} tables pending schema migration or restricted by RLS)</small>` : ''}`,
                confirmButtonColor: '#10b981'
            });
        } catch (err) {
            console.error('SQL export error:', err);
            Swal.fire('Error', 'Failed to generate SQL export: ' + (err.message || 'Unknown error'), 'error');
        } finally {
            setExportingSql(false);
        }
    };

    if (loading) {
        return (
            <div className="setting-container fade-in">
                <div className="setting-header">
                    <h2 className="setting-title">⚙️ Facility Settings</h2>
                </div>
                <div style={{ textAlign: 'center', padding: '3rem' }}>
                    <div className="spinner"></div>
                    <p>Loading settings...</p>
                </div>
            </div>
        );
    }

    return (
        <div className="setting-container fade-in">
            <div className="setting-header" style={{ marginBottom: '2rem' }}>
                <div>
                    <h2 className="setting-title">⚙️ Facility Settings</h2>
                    <p className="setting-card-subtitle" style={{ marginTop: '0.5rem' }}>
                        Manage facility details, billing identifiers, and financial configurations
                    </p>
                </div>
                <div style={{ display: 'flex', gap: '0.75rem', alignItems: 'center', flexWrap: 'wrap' }}>
                    <button
                        type="button"
                        onClick={handleExportSql}
                        disabled={exportingSql}
                        style={{
                            display: 'flex',
                            alignItems: 'center',
                            gap: '8px',
                            background: 'rgba(16, 185, 129, 0.12)',
                            color: '#10b981',
                            border: '1px solid rgba(16, 185, 129, 0.3)',
                            padding: '0.75rem 1.5rem',
                            borderRadius: '10px',
                            fontSize: '0.95rem',
                            fontWeight: 600,
                            cursor: exportingSql ? 'not-allowed' : 'pointer',
                            transition: 'all 0.2s ease',
                            boxShadow: '0 2px 4px rgba(0,0,0,0.05)'
                        }}
                        title="Download complete SQL file containing all database tables and data"
                    >
                        <span>{exportingSql ? '⏳' : '📥'}</span>
                        {exportingSql ? 'Generating SQL...' : 'Export Database (.sql)'}
                    </button>
                    <button
                        type="button"
                        className="setting-btn-add"
                        onClick={handleSave}
                        disabled={saving}
                        style={{
                            padding: '0.75rem 2rem',
                            fontSize: '1rem',
                            boxShadow: '0 4px 6px -1px rgba(37, 99, 235, 0.2)',
                            minWidth: '180px'
                        }}
                    >
                        <span>{saving ? '⏳' : '💾'}</span>
                        {saving ? 'Saving Changes...' : 'Save Settings'}
                    </button>
                </div>
            </div>

            <div className="settings-main-layout">

                {/* Left Column: Preview Cards */}
                <div style={{ display: 'flex', flexDirection: 'column', gap: '1.5rem', minWidth: 0 }}>
                    <div className="setting-section-header" style={{ marginBottom: '1rem' }}>
                        <h3 style={{ fontSize: '1.25rem', color: 'var(--text-primary)', fontWeight: '700' }}>HCFA Preview</h3>
                        <p style={{ fontSize: '0.875rem', color: 'var(--text-secondary)' }}>Live preview of claim form box data</p>
                    </div>

                    <div style={{ background: 'var(--bg-card)', padding: '1.5rem', borderRadius: '16px', boxShadow: '0 4px 6px -1px rgba(0,0,0,0.05)', border: '1px solid var(--border-color)', position: 'relative', overflow: 'hidden' }}>
                        <div style={{ position: 'absolute', top: 0, left: 0, width: '4px', height: '100%', background: '#0d9488' }}></div>
                        <div style={{ fontSize: '0.8125rem', color: '#0d9488', fontWeight: '700', marginBottom: '0.75rem', textTransform: 'uppercase', letterSpacing: '0.05em' }}>Box 25 - Federal Tax ID</div>
                        <div style={{ fontSize: '1.5rem', fontWeight: '700', color: 'var(--text-primary)', fontFamily: 'monospace' }}>{settings.tax_id || 'Not Set'}</div>
                    </div>

                    <div style={{ background: 'var(--bg-card)', padding: '1.5rem', borderRadius: '16px', boxShadow: '0 4px 6px -1px rgba(0,0,0,0.05)', border: '1px solid var(--border-color)', position: 'relative', overflow: 'hidden' }}>
                        <div style={{ position: 'absolute', top: 0, left: 0, width: '4px', height: '100%', background: '#0ea5e9' }}></div>
                        <div style={{ fontSize: '0.8125rem', color: '#0ea5e9', fontWeight: '700', marginBottom: '0.75rem', textTransform: 'uppercase', letterSpacing: '0.05em' }}>Box 32 - Service Facility</div>
                        <div style={{ fontSize: '1.125rem', fontWeight: '700', color: 'var(--text-primary)', marginBottom: '0.25rem' }}>{settings.facility_name || 'Not Set'}</div>
                        <div style={{ fontSize: '0.875rem', color: 'var(--text-secondary)', lineHeight: '1.5' }}>
                            {settings.facility_address && <div>{settings.facility_address}</div>}
                            {(settings.facility_city || settings.facility_state || settings.facility_zip) && (
                                <div>{settings.facility_city}, {settings.facility_state} {settings.facility_zip}</div>
                            )}
                        </div>
                    </div>

                    <div style={{ background: 'var(--bg-card)', padding: '1.5rem', borderRadius: '16px', boxShadow: '0 4px 6px -1px rgba(0,0,0,0.05)', border: '1px solid var(--border-color)', position: 'relative', overflow: 'hidden' }}>
                        <div style={{ position: 'absolute', top: 0, left: 0, width: '4px', height: '100%', background: '#10b981' }}></div>
                        <div style={{ fontSize: '0.8125rem', color: '#10b981', fontWeight: '700', marginBottom: '0.75rem', textTransform: 'uppercase', letterSpacing: '0.05em' }}>Box 33 - Billing Provider</div>
                        <div style={{ fontSize: '1.125rem', fontWeight: '700', color: 'var(--text-primary)', marginBottom: '0.25rem' }}>{settings.facility_name || 'Not Set'}</div>
                        <div style={{ fontSize: '0.875rem', color: 'var(--text-secondary)', display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                            <span>📞</span> {settings.facility_phone || 'No phone'}
                        </div>
                    </div>

                    {/* Info Box */}
                    <div style={{
                        padding: '1.25rem',
                        background: 'rgba(14, 165, 233, 0.1)',
                        borderRadius: '16px',
                        border: '1px solid rgba(14, 165, 233, 0.3)',
                        display: 'flex',
                        gap: '1rem',
                        alignItems: 'flex-start'
                    }}>
                        <span style={{ fontSize: '1.5rem' }}>💡</span>
                        <div>
                            <strong style={{ color: 'var(--info-color)', fontSize: '0.9rem', display: 'block', marginBottom: '0.25rem' }}>
                                Auto-Synced Data
                            </strong>
                            <p style={{ margin: 0, fontSize: '0.8rem', color: 'var(--text-secondary)', lineHeight: '1.5' }}>
                                These settings populate your HCFA-1500 forms. Verify accuracy before generating claims.
                            </p>
                        </div>
                    </div>
                </div>

                {/* Right Column: Form */}
                <form onSubmit={handleSave} style={{ display: 'flex', flexDirection: 'column', gap: '2rem', minWidth: 0 }}>

                    {/* Section 1: Facility Details */}
                    <div className="setting-content-card" style={{ padding: '2rem' }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem', marginBottom: '1.5rem', paddingBottom: '1rem', borderBottom: '1px solid var(--border-color)' }}>
                            <div style={{ background: 'rgba(59, 130, 246, 0.1)', padding: '0.5rem', borderRadius: '8px', color: '#2563eb' }}>
                                <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M3 21h18" /><path d="M5 21V7l8-4 8 4v14" /><path d="M17 21v-8H7v8" /></svg>
                            </div>
                            <h3 style={{ fontSize: '1.125rem', color: 'var(--text-primary)', margin: 0 }}>Facility Details</h3>
                        </div>

                        <div style={{ display: 'grid', gap: '1.5rem' }}>
                            <div className="setting-form-group">
                                <label style={{ fontWeight: 600, color: 'var(--text-secondary)', marginBottom: '0.5rem', display: 'block' }}>Facility Name <span style={{ color: '#ef4444' }}>*</span></label>
                                <input
                                    className="setting-form-input"
                                    type="text"
                                    name="facility_name"
                                    value={settings.facility_name}
                                    onChange={handleChange}
                                    required
                                    placeholder="e.g., Naples Surgery Center"
                                    style={{ height: '48px', fontSize: '1rem' }}
                                />
                            </div>

                            <div className="setting-form-group">
                                <label style={{ fontWeight: 600, color: 'var(--text-secondary)', marginBottom: '0.5rem', display: 'block' }}>Street Address <span style={{ color: '#ef4444' }}>*</span></label>
                                <input
                                    className="setting-form-input"
                                    type="text"
                                    name="facility_address"
                                    value={settings.facility_address}
                                    onChange={handleChange}
                                    required
                                    placeholder="e.g., 123 Medical Blvd"
                                    style={{ height: '48px' }}
                                />
                            </div>

                            <div className="settings-address-grid">
                                <div className="setting-form-group">
                                    <label style={{ fontWeight: 600, color: 'var(--text-secondary)', marginBottom: '0.5rem', display: 'block' }}>City <span style={{ color: '#ef4444' }}>*</span></label>
                                    <input
                                        className="setting-form-input"
                                        type="text"
                                        name="facility_city"
                                        value={settings.facility_city}
                                        onChange={handleChange}
                                        required
                                        placeholder="Naples"
                                        style={{ height: '48px' }}
                                    />
                                </div>
                                <div className="setting-form-group">
                                    <label style={{ fontWeight: 600, color: 'var(--text-secondary)', marginBottom: '0.5rem', display: 'block' }}>State <span style={{ color: '#ef4444' }}>*</span></label>
                                    <input
                                        className="setting-form-input"
                                        type="text"
                                        name="facility_state"
                                        value={settings.facility_state}
                                        onChange={handleChange}
                                        required
                                        maxLength={2}
                                        placeholder="FL"
                                        style={{ textTransform: 'uppercase', textAlign: 'center', height: '48px' }}
                                    />
                                </div>
                                <div className="setting-form-group">
                                    <label style={{ fontWeight: 600, color: 'var(--text-secondary)', marginBottom: '0.5rem', display: 'block' }}>ZIP <span style={{ color: '#ef4444' }}>*</span></label>
                                    <input
                                        className="setting-form-input"
                                        type="text"
                                        name="facility_zip"
                                        value={settings.facility_zip}
                                        onChange={handleChange}
                                        required
                                        placeholder="34102"
                                        style={{ height: '48px' }}
                                    />
                                </div>
                            </div>

                            <div className="setting-form-group">
                                <label style={{ fontWeight: 600, color: 'var(--text-secondary)', marginBottom: '0.5rem', display: 'block' }}>Phone Number <span style={{ color: '#ef4444' }}>*</span></label>
                                <input
                                    className="setting-form-input"
                                    type="tel"
                                    name="facility_phone"
                                    value={settings.facility_phone}
                                    onChange={handleChange}
                                    required
                                    placeholder="(555) 123-4567"
                                    style={{ height: '48px' }}
                                />
                            </div>
                        </div>
                    </div>

                    {/* Section 2: Billing Identifiers */}
                    <div className="setting-content-card" style={{ padding: '2rem' }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem', marginBottom: '1.5rem', paddingBottom: '1rem', borderBottom: '1px solid var(--border-color)' }}>
                            <div style={{ background: 'rgba(16, 185, 129, 0.1)', padding: '0.5rem', borderRadius: '8px', color: '#16a34a' }}>
                                <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><rect x="2" y="4" width="20" height="16" rx="2" /><line x1="12" y1="11" x2="12" y2="17" /><line x1="9" y1="14" x2="15" y2="14" /></svg>
                            </div>
                            <h3 style={{ fontSize: '1.125rem', color: 'var(--text-primary)', margin: 0 }}>Billing Identifiers</h3>
                        </div>

                        <div className="settings-two-col-grid">
                            <div className="setting-form-group">
                                <label style={{ fontWeight: 600, color: 'var(--text-secondary)', marginBottom: '0.5rem', display: 'block' }}>Federal Tax ID (EIN) <span style={{ color: '#ef4444' }}>*</span></label>
                                <input
                                    className="setting-form-input"
                                    type="text"
                                    name="tax_id"
                                    value={settings.tax_id}
                                    onChange={handleChange}
                                    required
                                    placeholder="59-1234567"
                                    style={{ height: '48px', fontFamily: 'monospace', letterSpacing: '0.05em' }}
                                />
                            </div>
                            <div className="setting-form-group">
                                <label style={{ fontWeight: 600, color: 'var(--text-secondary)', marginBottom: '0.5rem', display: 'block' }}>NPI Number</label>
                                <input
                                    className="setting-form-input"
                                    type="text"
                                    name="npi"
                                    value={settings.npi}
                                    onChange={handleChange}
                                    placeholder="1234567890"
                                    style={{ height: '48px', fontFamily: 'monospace', letterSpacing: '0.05em' }}
                                />
                            </div>
                        </div>
                    </div>

                    {/* Section 3: AI Configuration */}
                    <div className="setting-content-card" style={{ padding: '2rem' }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem', marginBottom: '1.5rem', paddingBottom: '1rem', borderBottom: '1px solid var(--border-color)' }}>
                            <div style={{ background: 'rgba(2, 132, 199, 0.1)', padding: '0.5rem', borderRadius: '8px', color: '#0284c7' }}>
                                <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M12 2a10 10 0 1 0 10 10 4 4 0 0 1-5-5 4 4 0 0 1-5-5" /></svg>
                            </div>
                            <h3 style={{ fontSize: '1.125rem', color: 'var(--text-primary)', margin: 0 }}>AI Configuration</h3>
                        </div>

                        <div className="setting-form-group">
                            <label style={{ fontWeight: 600, color: 'var(--text-secondary)', marginBottom: '0.5rem', display: 'block' }}>AI Engine & Secret Architecture</label>
                            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '1rem', background: 'rgba(255, 255, 255, 0.03)', border: '1px solid var(--border-color)', borderRadius: '8px' }}>
                                <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem' }}>
                                    <div style={{ width: '10px', height: '10px', borderRadius: '50%', background: '#10b981', boxShadow: '0 0 8px #10b981' }}></div>
                                    <div>
                                        <div style={{ fontWeight: 600, color: 'var(--text-primary)', fontSize: '0.9rem' }}>Server-Side AI Proxy (gemini-proxy)</div>
                                        <div style={{ fontSize: '0.8rem', color: 'var(--text-secondary)' }}>Master secrets isolated in Supabase Vault environment; zero client exposure</div>
                                    </div>
                                </div>
                                <span style={{ fontSize: '0.8125rem', fontWeight: 600, color: '#10b981', background: 'rgba(16, 185, 129, 0.1)', border: '1px solid rgba(16, 185, 129, 0.2)', padding: '4px 10px', borderRadius: '9999px' }}>
                                    Active & Protected
                                </span>
                            </div>
                            <p style={{ marginTop: '0.5rem', fontSize: '0.85rem', color: 'var(--text-secondary)' }}>
                                Third-party Google AI keys are managed exclusively via Supabase Edge Function environment variables, preventing client-side network exposure and unauthorized table reads.
                            </p>
                            <div style={{ marginTop: '0.75rem', display: 'inline-flex', alignItems: 'center', gap: '0.5rem', background: 'rgba(255, 255, 255, 0.05)', padding: '0.5rem 1rem', borderRadius: '8px', fontSize: '0.8rem', color: 'var(--text-secondary)' }}>
                                <span style={{ fontSize: '1rem' }}>🛡️</span>
                                <strong>Rate Limit & Tenancy Protection:</strong> Server-Enforced
                            </div>
                        </div>

                        <div className="setting-form-group" style={{ marginTop: '1.5rem', borderTop: '1px solid var(--border-color)', paddingTop: '1.5rem' }}>
                            <label style={{ fontWeight: 600, color: 'var(--text-secondary)', marginBottom: '0.5rem', display: 'block' }}>Restricted Access (Optional)</label>
                            <input
                                className="setting-form-input"
                                type="email"
                                name="ai_allowed_email"
                                value={settings.ai_allowed_email || ''}
                                onChange={handleChange}
                                placeholder="Enter specific user email (e.g., admin@hospital.com)"
                                style={{ height: '48px' }}
                            />
                            <p style={{ marginTop: '0.5rem', fontSize: '0.85rem', color: 'var(--text-secondary)' }}>
                                If entered, <strong>ONLY</strong> this user will be able to use the AI features. Leave empty to allow all registered users.
                            </p>
                        </div>
                    </div>

                    {/* Section 4: Financial Logic */}
                    <div className="setting-content-card" style={{ padding: '2rem', border: '2px solid var(--border-color)' }}>
                        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '1.25rem', paddingBottom: '1rem', borderBottom: '1px solid var(--border-color)', flexWrap: 'wrap', gap: '0.5rem' }}>
                            <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem' }}>
                                <div style={{ background: 'rgba(234, 88, 12, 0.1)', padding: '0.5rem', borderRadius: '8px', color: '#ea580c' }}>
                                    <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M12 2v20" /><path d="M17 5H9.5a3.5 3.5 0 0 0 0 7h5a3.5 3.5 0 0 1 0 7H6" /></svg>
                                </div>
                                <div>
                                    <h3 style={{ fontSize: '1.125rem', color: 'var(--text-primary)', margin: 0 }}>Financial Configurations</h3>
                                    <span style={{ fontSize: '0.8rem', color: 'var(--text-secondary)' }}>
                                        Facility: <strong>{facilityDetails?.name || activeFacility?.name || settings.facility_name || 'Naples Surgery Center'}</strong>
                                    </span>
                                </div>
                            </div>

                            {/* Status Badge */}
                            <div>
                                {settings.apply_medicare_mppr ? (
                                    <span className="settings-status-badge settings-status-badge--enabled">
                                        <span style={{ width: '8px', height: '8px', borderRadius: '50%', background: '#10b981' }}></span>
                                        Enabled
                                    </span>
                                ) : (
                                    <span className="settings-status-badge settings-status-badge--disabled">
                                        <span style={{ width: '8px', height: '8px', borderRadius: '50%', background: '#94a3b8' }}></span>
                                        Disabled (Default)
                                    </span>
                                )}
                            </div>
                        </div>

                        {/* Security Banner for Read-Only Roles */}
                        {!canToggleMPPR && (
                            <div className="settings-readonly-banner">
                                <span style={{ fontSize: '1.1rem' }}>🔒</span>
                                <div>
                                    <strong>Read-Only Access:</strong> Only <strong>Super Administrators</strong> and <strong>Facility Administrators</strong> can modify facility financial settings. Your assigned role is <code>{userRole}</code>.
                                </div>
                            </div>
                        )}

                        <label style={{
                            display: 'flex',
                            gap: '1rem',
                            cursor: canToggleMPPR ? 'pointer' : 'not-allowed',
                            padding: '1.25rem',
                            borderRadius: '12px',
                            transition: 'all 0.2s ease',
                            background: settings.apply_medicare_mppr ? 'rgba(16, 185, 129, 0.06)' : 'rgba(255, 255, 255, 0.02)',
                            border: settings.apply_medicare_mppr ? '1px solid rgba(16, 185, 129, 0.3)' : '1px solid var(--border-color)',
                            opacity: canToggleMPPR ? 1 : 0.8
                        }}>
                            <div style={{ position: 'relative', width: '48px', height: '28px', flexShrink: 0 }}>
                                <input
                                    type="checkbox"
                                    name="apply_medicare_mppr"
                                    checked={settings.apply_medicare_mppr || false}
                                    onChange={handleChange}
                                    disabled={!canToggleMPPR}
                                    style={{ opacity: 0, width: 0, height: 0 }}
                                />
                                <div style={{
                                    position: 'absolute',
                                    top: 0, left: 0, right: 0, bottom: 0,
                                    background: settings.apply_medicare_mppr ? '#10b981' : '#cbd5e1',
                                    borderRadius: '34px',
                                    transition: '0.3s'
                                }}></div>
                                <div style={{
                                    position: 'absolute',
                                    content: '""',
                                    height: '20px',
                                    width: '20px',
                                    left: settings.apply_medicare_mppr ? '24px' : '4px',
                                    bottom: '4px',
                                    backgroundColor: 'white',
                                    borderRadius: '50%',
                                    transition: '0.3s',
                                    boxShadow: '0 2px 4px rgba(0,0,0,0.2)'
                                }}></div>
                            </div>
                            <div style={{ flex: 1 }}>
                                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '0.25rem' }}>
                                    <strong style={{ fontSize: '1rem', color: 'var(--text-primary)' }}>
                                        Apply Medicare MPPR Rule
                                    </strong>
                                </div>
                                <div style={{ fontSize: '0.875rem', color: 'var(--text-secondary)', lineHeight: '1.5', marginBottom: '0.75rem' }}>
                                    Enforce CMS Multiple Procedure Payment Reduction for multi-procedure surgical encounters.
                                </div>

                                <div style={{ background: 'rgba(0, 0, 0, 0.03)', padding: '0.75rem 1rem', borderRadius: '8px', fontSize: '0.8rem', color: 'var(--text-secondary)', lineHeight: '1.5' }}>
                                    <ul style={{ margin: 0, paddingLeft: '1.25rem' }}>
                                        <li><strong>Primary Procedure:</strong> Reimbursed at 100% of the allowable rate.</li>
                                        <li><strong>Secondary Procedures:</strong> Reduced by 50% for eligible surgical CPT codes.</li>
                                        <li><strong>Add-on Codes (+):</strong> Exempt from reduction (reimbursed at 100%).</li>
                                        <li><strong>Device-Intensive Codes (J8):</strong> 50% discount applies strictly to the non-device service portion.</li>
                                        <li><strong>Commercial Payers:</strong> Not affected by this Medicare setting unless explicitly contracted.</li>
                                    </ul>
                                </div>

                                {settings.apply_medicare_mppr && (
                                    <div className="settings-mppr-active-note">
                                        ✅ MPPR Active: Secondary Medicare surgical lines will be billed at 50%.
                                    </div>
                                )}
                            </div>
                        </label>
                    </div>

                    {/* Display Scale & Brightness */}
                    <div className="setting-content-card" style={{ padding: '2rem', marginBottom: '1.5rem' }}>
                        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '1.25rem', paddingBottom: '1rem', borderBottom: '1px solid var(--border-color)', flexWrap: 'wrap', gap: '1rem' }}>
                            <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem' }}>
                                <div style={{ background: 'rgba(13, 148, 136, 0.12)', padding: '0.5rem', borderRadius: '8px', color: '#0d9488' }}>
                                    <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="4"/><path d="M12 2v2"/><path d="M12 20v2"/><path d="m4.93 4.93 1.41 1.41"/><path d="m17.66 17.66 1.41 1.41"/><path d="M2 12h2"/><path d="M20 12h2"/><path d="m6.34 17.66-1.41 1.41"/><path d="m19.07 4.93-1.41 1.41"/></svg>
                                </div>
                                <div>
                                    <h3 style={{ fontSize: '1.125rem', color: 'var(--text-primary)', margin: 0 }}>Display Scale &amp; Brightness</h3>
                                    <p style={{ margin: '0.2rem 0 0 0', fontSize: '0.84rem', color: 'var(--text-secondary)' }}>
                                        Adjust global clinical typography scale ({FONT_SCALE_MIN}%–{FONT_SCALE_MAX}%) and screen brightness ({BRIGHTNESS_MIN}%–{BRIGHTNESS_MAX}%). Saved immediately across themes.
                                    </p>
                                </div>
                            </div>
                            <button
                                type="button"
                                onClick={() => {
                                    const reset = saveDisplayPreferences(DEFAULT_DISPLAY_PREFS);
                                    setDisplayPrefs(reset);
                                }}
                                disabled={
                                    displayPrefs.fontScale === DEFAULT_DISPLAY_PREFS.fontScale &&
                                    displayPrefs.brightness === DEFAULT_DISPLAY_PREFS.brightness
                                }
                                style={{
                                    background: 'transparent',
                                    border: '1px solid var(--border-color)',
                                    color: 'var(--text-secondary)',
                                    padding: '0.45rem 0.9rem',
                                    borderRadius: '6px',
                                    cursor: 'pointer',
                                    fontSize: '0.82rem',
                                    fontWeight: 600,
                                    opacity: displayPrefs.fontScale === DEFAULT_DISPLAY_PREFS.fontScale && displayPrefs.brightness === DEFAULT_DISPLAY_PREFS.brightness ? 0.5 : 1
                                }}
                            >
                                Reset Display Defaults
                            </button>
                        </div>

                        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(260px, 1fr))', gap: '1.5rem' }}>
                            <div style={{ background: 'var(--bg-main)', padding: '1.25rem', borderRadius: '12px', border: '1px solid var(--border-color)' }}>
                                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.75rem' }}>
                                    <label htmlFor="settings-font-scale-range" style={{ fontWeight: 700, color: 'var(--text-primary)', fontSize: '0.92rem' }}>
                                        Font Size Scale
                                    </label>
                                    <span style={{ fontWeight: 700, color: '#0d9488', fontSize: '0.92rem', fontVariantNumeric: 'tabular-nums' }}>
                                        {displayPrefs.fontScale}%
                                    </span>
                                </div>
                                <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem' }}>
                                    <button
                                        type="button"
                                        aria-label="Decrease font size scale"
                                        className="display-stepper-btn"
                                        style={{ width: '34px', height: '32px', border: '1px solid var(--border-color)' }}
                                        disabled={displayPrefs.fontScale <= FONT_SCALE_MIN}
                                        onClick={() => updateDisplayPreference({ fontScale: displayPrefs.fontScale - FONT_SCALE_STEP })}
                                    >
                                        A−
                                    </button>
                                    <input
                                        id="settings-font-scale-range"
                                        type="range"
                                        min={FONT_SCALE_MIN}
                                        max={FONT_SCALE_MAX}
                                        step={FONT_SCALE_STEP}
                                        value={displayPrefs.fontScale}
                                        onChange={(e) => updateDisplayPreference({ fontScale: Number(e.target.value) })}
                                        style={{ flex: 1, accentColor: '#0d9488', cursor: 'pointer' }}
                                    />
                                    <button
                                        type="button"
                                        aria-label="Increase font size scale"
                                        className="display-stepper-btn"
                                        style={{ width: '34px', height: '32px', border: '1px solid var(--border-color)' }}
                                        disabled={displayPrefs.fontScale >= FONT_SCALE_MAX}
                                        onClick={() => updateDisplayPreference({ fontScale: displayPrefs.fontScale + FONT_SCALE_STEP })}
                                    >
                                        A+
                                    </button>
                                </div>
                                <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.8125rem', color: 'var(--text-muted)', marginTop: '0.5rem' }}>
                                    <span>{FONT_SCALE_MIN}% (Compact)</span>
                                    <span>100% (Default)</span>
                                    <span>{FONT_SCALE_MAX}% (Large)</span>
                                </div>
                            </div>

                            <div style={{ background: 'var(--bg-main)', padding: '1.25rem', borderRadius: '12px', border: '1px solid var(--border-color)' }}>
                                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.75rem' }}>
                                    <label htmlFor="settings-brightness-range" style={{ fontWeight: 700, color: 'var(--text-primary)', fontSize: '0.92rem' }}>
                                        Screen Brightness
                                    </label>
                                    <span style={{ fontWeight: 700, color: '#0284c7', fontSize: '0.92rem', fontVariantNumeric: 'tabular-nums' }}>
                                        {displayPrefs.brightness}%
                                    </span>
                                </div>
                                <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem' }}>
                                    <button
                                        type="button"
                                        aria-label="Decrease screen brightness"
                                        className="display-stepper-btn"
                                        style={{ width: '34px', height: '32px', border: '1px solid var(--border-color)' }}
                                        disabled={displayPrefs.brightness <= BRIGHTNESS_MIN}
                                        onClick={() => updateDisplayPreference({ brightness: displayPrefs.brightness - BRIGHTNESS_STEP })}
                                    >
                                        −
                                    </button>
                                    <input
                                        id="settings-brightness-range"
                                        type="range"
                                        min={BRIGHTNESS_MIN}
                                        max={BRIGHTNESS_MAX}
                                        step={BRIGHTNESS_STEP}
                                        value={displayPrefs.brightness}
                                        onChange={(e) => updateDisplayPreference({ brightness: Number(e.target.value) })}
                                        style={{ flex: 1, accentColor: '#0284c7', cursor: 'pointer' }}
                                    />
                                    <button
                                        type="button"
                                        aria-label="Increase screen brightness"
                                        className="display-stepper-btn"
                                        style={{ width: '34px', height: '32px', border: '1px solid var(--border-color)' }}
                                        disabled={displayPrefs.brightness >= BRIGHTNESS_MAX}
                                        onClick={() => updateDisplayPreference({ brightness: displayPrefs.brightness + BRIGHTNESS_STEP })}
                                    >
                                        +
                                    </button>
                                </div>
                                <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.8125rem', color: 'var(--text-muted)', marginTop: '0.5rem' }}>
                                    <span>{BRIGHTNESS_MIN}% (Dim)</span>
                                    <span>100% (Standard)</span>
                                    <span>{BRIGHTNESS_MAX}% (Vivid)</span>
                                </div>
                            </div>
                        </div>
                    </div>

                    {/* Section 5: Theme Configurations */}
                    <div className="setting-content-card" style={{ padding: '2rem' }}>
                        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '1.5rem', paddingBottom: '1rem', borderBottom: '1px solid var(--border-color)', flexWrap: 'wrap', gap: '0.75rem' }}>
                            <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem' }}>
                                <div style={{ background: 'rgba(59, 130, 246, 0.1)', padding: '0.5rem', borderRadius: '8px', color: '#2563eb' }}>
                                    <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><circle cx="12" cy="12" r="10"/><path d="M12 2a14.5 14.5 0 0 0 0 20 14.5 14.5 0 0 0 0-20"/></svg>
                                </div>
                                <h3 style={{ fontSize: '1.125rem', color: 'var(--text-primary)', margin: 0 }}>Theme Configurations</h3>
                            </div>
                            <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap' }}>
                                <button
                                    type="button"
                                    onClick={() => applyColorPreset('modernMedical')}
                                    style={{ background: 'rgba(37, 99, 235, 0.12)', border: '1px solid rgba(37, 99, 235, 0.35)', color: '#3b82f6', padding: '0.45rem 0.85rem', borderRadius: '6px', cursor: 'pointer', fontSize: '0.82rem', display: 'flex', alignItems: 'center', gap: '0.4rem', fontWeight: 600 }}
                                    title="Deep slate and obsidian executive palette (Recommended)"
                                >
                                    ✨ Modern Medical (Recommended)
                                </button>
                                <button
                                    type="button"
                                    onClick={() => applyColorPreset('surgicalMinimalist')}
                                    style={{ background: 'transparent', border: '1px solid var(--border-color)', color: 'var(--text-secondary)', padding: '0.45rem 0.85rem', borderRadius: '6px', cursor: 'pointer', fontSize: '0.82rem', display: 'flex', alignItems: 'center', gap: '0.4rem' }}
                                    title="High precision clinical surgical palette"
                                >
                                    🏥 Surgical Minimalist
                                </button>
                                <button
                                    type="button"
                                    onClick={() => applyColorPreset('emeraldClinical')}
                                    style={{ background: 'rgba(16, 185, 129, 0.12)', border: '1px solid rgba(16, 185, 129, 0.35)', color: '#059669', padding: '0.45rem 0.85rem', borderRadius: '6px', cursor: 'pointer', fontSize: '0.82rem', display: 'flex', alignItems: 'center', gap: '0.4rem', fontWeight: 600 }}
                                    title="White & Emerald high-contrast clinical scrub palette"
                                >
                                    🌿 White & Emerald
                                </button>
                                <button
                                    type="button"
                                    onClick={resetThemeDefaults}
                                    style={{ background: 'transparent', border: '1px solid var(--border-color)', color: 'var(--text-secondary)', padding: '0.45rem 0.85rem', borderRadius: '6px', cursor: 'pointer', fontSize: '0.82rem', display: 'flex', alignItems: 'center', gap: '0.4rem' }}
                                >
                                    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8"/><path d="M3 3v5h5"/></svg>
                                    Reset
                                </button>
                            </div>
                        </div>

                        <div className="settings-theme-grid">
                            {/* Light Mode Colors */}
                            <div style={{ background: 'var(--bg-main)', padding: '1.5rem', borderRadius: '12px', border: '1px solid var(--border-color)', minWidth: 0 }}>
                                <h4 style={{ margin: '0 0 1rem 0', color: 'var(--text-primary)' }}>Light Mode Settings</h4>
                                <div className="setting-form-group">
                                    <label style={{ fontWeight: 600, color: 'var(--text-secondary)', marginBottom: '0.5rem', display: 'block' }}>Sidebar Background Color</label>
                                    <div className="settings-color-row">
                                        <input
                                            type="color"
                                            name="light_sidebar_color"
                                            value={isValidHex(settings.light_sidebar_color) ? settings.light_sidebar_color : '#0f172a'}
                                            onChange={handleChange}
                                            style={{ width: '48px', height: '48px', padding: '0', border: 'none', borderRadius: '8px', cursor: 'pointer', flexShrink: 0 }}
                                        />
                                        <input
                                            className="setting-form-input"
                                            type="text"
                                            name="light_sidebar_color"
                                            value={settings.light_sidebar_color || '#0f172a'}
                                            onChange={handleChange}
                                            placeholder="#0f172a"
                                            style={{ height: '48px', fontFamily: 'monospace', minWidth: 0 }}
                                        />
                                    </div>
                                </div>
                                <div className="setting-form-group" style={{ marginTop: '1rem' }}>
                                    <label style={{ fontWeight: 600, color: 'var(--text-secondary)', marginBottom: '0.5rem', display: 'block' }}>Main Panel Background Color</label>
                                    <div className="settings-color-row">
                                        <input
                                            type="color"
                                            name="light_bg_color"
                                            value={isValidHex(settings.light_bg_color) ? settings.light_bg_color : '#f8fafc'}
                                            onChange={handleChange}
                                            style={{ width: '48px', height: '48px', padding: '0', border: 'none', borderRadius: '8px', cursor: 'pointer', flexShrink: 0 }}
                                        />
                                        <input
                                            className="setting-form-input"
                                            type="text"
                                            name="light_bg_color"
                                            value={settings.light_bg_color || '#f8fafc'}
                                            onChange={handleChange}
                                            placeholder="#f8fafc"
                                            style={{ height: '48px', fontFamily: 'monospace', minWidth: 0 }}
                                        />
                                    </div>
                                </div>
                                <div className="setting-form-group" style={{ marginTop: '1rem' }}>
                                    <label style={{ fontWeight: 600, color: 'var(--text-secondary)', marginBottom: '0.5rem', display: 'block' }}>Portal (Card) Background Color</label>
                                    <div className="settings-color-row">
                                        <input
                                            type="color"
                                            name="light_portal_color"
                                            value={isValidHex(settings.light_portal_color) ? settings.light_portal_color : '#ffffff'}
                                            onChange={handleChange}
                                            style={{ width: '48px', height: '48px', padding: '0', border: 'none', borderRadius: '8px', cursor: 'pointer', flexShrink: 0 }}
                                        />
                                        <input
                                            className="setting-form-input"
                                            type="text"
                                            name="light_portal_color"
                                            value={settings.light_portal_color || '#ffffff'}
                                            onChange={handleChange}
                                            placeholder="#ffffff"
                                            style={{ height: '48px', fontFamily: 'monospace', minWidth: 0 }}
                                        />
                                    </div>
                                </div>
                                <div className="setting-form-group" style={{ marginTop: '1rem' }}>
                                    <label style={{ fontWeight: 600, color: 'var(--text-secondary)', marginBottom: '0.5rem', display: 'block' }}>Text Color</label>
                                    <div className="settings-color-row">
                                        <input
                                            type="color"
                                            name="light_text_color"
                                            value={isValidHex(settings.light_text_color) ? settings.light_text_color : '#0f172a'}
                                            onChange={handleChange}
                                            style={{ width: '48px', height: '48px', padding: '0', border: 'none', borderRadius: '8px', cursor: 'pointer', flexShrink: 0 }}
                                        />
                                        <input
                                            className="setting-form-input"
                                            type="text"
                                            name="light_text_color"
                                            value={settings.light_text_color || '#0f172a'}
                                            onChange={handleChange}
                                            placeholder="#0f172a"
                                            style={{ height: '48px', fontFamily: 'monospace', minWidth: 0 }}
                                        />
                                    </div>
                                </div>
                                <div className="setting-form-group" style={{ marginTop: '1rem' }}>
                                    <label style={{ fontWeight: 600, color: 'var(--text-secondary)', marginBottom: '0.5rem', display: 'block' }}>Label Color</label>
                                    <div className="settings-color-row">
                                        <input
                                            type="color"
                                            name="light_label_color"
                                            value={isValidHex(settings.light_label_color) ? settings.light_label_color : '#475569'}
                                            onChange={handleChange}
                                            style={{ width: '48px', height: '48px', padding: '0', border: 'none', borderRadius: '8px', cursor: 'pointer', flexShrink: 0 }}
                                        />
                                        <input
                                            className="setting-form-input"
                                            type="text"
                                            name="light_label_color"
                                            value={settings.light_label_color || '#475569'}
                                            onChange={handleChange}
                                            placeholder="#475569"
                                            style={{ height: '48px', fontFamily: 'monospace', minWidth: 0 }}
                                        />
                                    </div>
                                </div>
                            </div>

                            {/* Dark Mode Colors */}
                            <div style={{ background: 'var(--bg-main)', padding: '1.5rem', borderRadius: '12px', border: '1px solid var(--border-color)', minWidth: 0 }}>
                                <h4 style={{ margin: '0 0 1rem 0', color: 'var(--text-primary)' }}>Dark Mode Settings</h4>
                                <div className="setting-form-group">
                                    <label style={{ fontWeight: 600, color: 'var(--text-secondary)', marginBottom: '0.5rem', display: 'block' }}>Sidebar Background Color</label>
                                    <div className="settings-color-row">
                                        <input
                                            type="color"
                                            name="dark_sidebar_color"
                                            value={isValidHex(settings.dark_sidebar_color) ? settings.dark_sidebar_color : '#090e17'}
                                            onChange={handleChange}
                                            style={{ width: '48px', height: '48px', padding: '0', border: 'none', borderRadius: '8px', cursor: 'pointer', flexShrink: 0 }}
                                        />
                                        <input
                                            className="setting-form-input"
                                            type="text"
                                            name="dark_sidebar_color"
                                            value={settings.dark_sidebar_color || '#090e17'}
                                            onChange={handleChange}
                                            placeholder="#090e17"
                                            style={{ height: '48px', fontFamily: 'monospace', minWidth: 0 }}
                                        />
                                    </div>
                                </div>
                                <div className="setting-form-group" style={{ marginTop: '1rem' }}>
                                    <label style={{ fontWeight: 600, color: 'var(--text-secondary)', marginBottom: '0.5rem', display: 'block' }}>Main Panel Background Color</label>
                                    <div className="settings-color-row">
                                        <input
                                            type="color"
                                            name="dark_bg_color"
                                            value={isValidHex(settings.dark_bg_color) ? settings.dark_bg_color : '#0f172a'}
                                            onChange={handleChange}
                                            style={{ width: '48px', height: '48px', padding: '0', border: 'none', borderRadius: '8px', cursor: 'pointer', flexShrink: 0 }}
                                        />
                                        <input
                                            className="setting-form-input"
                                            type="text"
                                            name="dark_bg_color"
                                            value={settings.dark_bg_color || '#0f172a'}
                                            onChange={handleChange}
                                            placeholder="#0f172a"
                                            style={{ height: '48px', fontFamily: 'monospace', minWidth: 0 }}
                                        />
                                    </div>
                                </div>
                                <div className="setting-form-group" style={{ marginTop: '1rem' }}>
                                    <label style={{ fontWeight: 600, color: 'var(--text-secondary)', marginBottom: '0.5rem', display: 'block' }}>Portal (Card) Background Color</label>
                                    <div className="settings-color-row">
                                        <input
                                            type="color"
                                            name="dark_portal_color"
                                            value={isValidHex(settings.dark_portal_color) ? settings.dark_portal_color : '#1e293b'}
                                            onChange={handleChange}
                                            style={{ width: '48px', height: '48px', padding: '0', border: 'none', borderRadius: '8px', cursor: 'pointer', flexShrink: 0 }}
                                        />
                                        <input
                                            className="setting-form-input"
                                            type="text"
                                            name="dark_portal_color"
                                            value={settings.dark_portal_color || '#1e293b'}
                                            onChange={handleChange}
                                            placeholder="#1e293b"
                                            style={{ height: '48px', fontFamily: 'monospace', minWidth: 0 }}
                                        />
                                    </div>
                                </div>
                                <div className="setting-form-group" style={{ marginTop: '1rem' }}>
                                    <label style={{ fontWeight: 600, color: 'var(--text-secondary)', marginBottom: '0.5rem', display: 'block' }}>Text Color</label>
                                    <div className="settings-color-row">
                                        <input
                                            type="color"
                                            name="dark_text_color"
                                            value={isValidHex(settings.dark_text_color) ? settings.dark_text_color : '#f8fafc'}
                                            onChange={handleChange}
                                            style={{ width: '48px', height: '48px', padding: '0', border: 'none', borderRadius: '8px', cursor: 'pointer', flexShrink: 0 }}
                                        />
                                        <input
                                            className="setting-form-input"
                                            type="text"
                                            name="dark_text_color"
                                            value={settings.dark_text_color || '#f8fafc'}
                                            onChange={handleChange}
                                            placeholder="#f8fafc"
                                            style={{ height: '48px', fontFamily: 'monospace', minWidth: 0 }}
                                        />
                                    </div>
                                </div>
                                <div className="setting-form-group" style={{ marginTop: '1rem' }}>
                                    <label style={{ fontWeight: 600, color: 'var(--text-secondary)', marginBottom: '0.5rem', display: 'block' }}>Label Color</label>
                                    <div className="settings-color-row">
                                        <input
                                            type="color"
                                            name="dark_label_color"
                                            value={isValidHex(settings.dark_label_color) ? settings.dark_label_color : '#94a3b8'}
                                            onChange={handleChange}
                                            style={{ width: '48px', height: '48px', padding: '0', border: 'none', borderRadius: '8px', cursor: 'pointer', flexShrink: 0 }}
                                        />
                                        <input
                                            className="setting-form-input"
                                            type="text"
                                            name="dark_label_color"
                                            value={settings.dark_label_color || '#94a3b8'}
                                            onChange={handleChange}
                                            placeholder="#94a3b8"
                                            style={{ height: '48px', fontFamily: 'monospace', minWidth: 0 }}
                                        />
                                    </div>
                                </div>
                            </div>
                        </div>
                    </div>

                    {/* Section 6: Enterprise Backup & Recovery Status */}
                    <div className="setting-content-card" style={{ padding: '2rem', border: '1px solid rgba(59, 130, 246, 0.35)', background: 'linear-gradient(180deg, rgba(59, 130, 246, 0.04) 0%, rgba(59, 130, 246, 0.01) 100%)' }}>
                        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '1.25rem', paddingBottom: '1rem', borderBottom: '1px solid var(--border-color)', flexWrap: 'wrap', gap: '1rem' }}>
                            <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem' }}>
                                <div style={{ background: 'rgba(59, 130, 246, 0.12)', padding: '0.5rem', borderRadius: '8px', color: '#2563eb' }}>
                                    <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                                        <ellipse cx="12" cy="5" rx="9" ry="3"></ellipse>
                                        <path d="M21 12c0 1.66-4 3-9 3s-9-1.34-9-3"></path>
                                        <path d="M3 5v14c0 1.66 4 3 9 3s9-1.34 9-3V5"></path>
                                    </svg>
                                </div>
                                <div>
                                    <h3 style={{ fontSize: '1.125rem', color: 'var(--text-primary)', margin: 0, fontWeight: '700' }}>Backup & Recovery Status</h3>
                                    <p style={{ margin: '0.2rem 0 0 0', fontSize: '0.85rem', color: 'var(--text-secondary)' }}>
                                        Server-side data protection, automated snapshots, and disaster recovery policy
                                    </p>
                                </div>
                            </div>
                            <span style={{ fontSize: '0.8125rem', fontWeight: 700, color: '#0284c7', background: 'rgba(2, 132, 199, 0.1)', padding: '0.35rem 0.75rem', borderRadius: '9999px', border: '1px solid rgba(2, 132, 199, 0.25)', textTransform: 'uppercase', letterSpacing: '0.05em' }}>
                                Server-Managed Infrastructure
                            </span>
                        </div>

                        <div style={{ marginBottom: '1.25rem', fontSize: '0.9rem', color: 'var(--text-secondary)', lineHeight: '1.6' }}>
                            In compliance with HIPAA Technical Safeguards (45 CFR § 164.308 / 164.312), database backups and disaster recovery are executed strictly server-side at the managed infrastructure tier. <strong>Unencrypted client-side browser database downloads have been quarantined and permanently disabled</strong> to prevent extraction of Protected Health Information (PHI), authentication credentials, and cross-facility records.
                        </div>

                        <div style={{ background: 'var(--bg-main)', padding: '1rem 1.25rem', borderRadius: '10px', border: '1px solid var(--border-color)', marginBottom: '1.25rem' }}>
                            <div style={{ fontSize: '0.8125rem', textTransform: 'uppercase', color: 'var(--text-secondary)', fontWeight: 700, letterSpacing: '0.05em', marginBottom: '0.625rem' }}>
                                Operational Infrastructure Controls
                            </div>
                            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))', gap: '0.75rem', fontSize: '0.85rem' }}>
                                <div style={{ background: 'var(--bg-card)', padding: '0.75rem 1rem', borderRadius: '8px', border: '1px solid var(--border-color)' }}>
                                    <div style={{ color: 'var(--text-secondary)', fontSize: '0.8125rem', marginBottom: '0.25rem' }}>Database Protection Tier</div>
                                    <div style={{ color: 'var(--text-primary)', fontWeight: 600 }}>External Supabase PostgreSQL</div>
                                </div>
                                <div style={{ background: 'var(--bg-card)', padding: '0.75rem 1rem', borderRadius: '8px', border: '1px solid var(--border-color)' }}>
                                    <div style={{ color: 'var(--text-secondary)', fontSize: '0.8125rem', marginBottom: '0.25rem' }}>Automated Backups / PITR</div>
                                    <div style={{ color: 'var(--text-primary)', fontWeight: 600 }}>Unverified (Console Check Required)</div>
                                </div>
                                <div style={{ background: 'var(--bg-card)', padding: '0.75rem 1rem', borderRadius: '8px', border: '1px solid var(--border-color)' }}>
                                    <div style={{ color: 'var(--text-secondary)', fontSize: '0.8125rem', marginBottom: '0.25rem' }}>Backup Verification</div>
                                    <div style={{ color: 'var(--text-primary)', fontWeight: 600 }}>Supabase Console Audit Only</div>
                                </div>
                            </div>
                        </div>

                        <div style={{ fontSize: '0.825rem', color: 'var(--text-secondary)', display: 'flex', alignItems: 'center', gap: '0.5rem', background: 'rgba(234, 179, 8, 0.08)', padding: '0.75rem 1rem', borderRadius: '8px', border: '1px solid rgba(234, 179, 8, 0.25)' }}>
                            <span style={{ fontSize: '1rem' }}>ℹ️</span>
                            <span><strong>Note:</strong> Client applications cannot verify external backup status, schedule snapshots, or execute database restores. Automated daily snapshots, Point-in-Time Recovery (PITR), and disaster recovery drills are unverified from the client and must be confirmed through the Supabase project dashboard according to Specification 15 (<code>docs/phases/15-OBSERVABILITY-MONITORING-BACKUPS.md</code>).</span>
                        </div>
                    </div>

                </form>
            </div>
        </div>
    );
};

export default Settings;
