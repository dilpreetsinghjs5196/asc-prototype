import { describeDataError } from '../utils/describeDataError';
import React, { useState, useEffect, useMemo } from 'react';
import { db } from '../lib/supabase';
import {
  UserCheck,
  Search,
  Download,
  Plus,
  Edit,
  Trash2,
  X,
  Building2,
  Award,
  Sparkles,
  ArrowLeft,
  Users,
  Activity,
  XCircle,
  Clock,
  TrendingUp
} from 'lucide-react';
import Swal from 'sweetalert2';

const CREDENTIAL_OPTIONS = ['MD', 'DO', 'DPM', 'DDS', 'DMD', 'MBBS'];

const SURGICAL_SPECIALTIES = [
  'Orthopedic Surgery',
  'Ophthalmology',
  'General Surgery',
  'Otolaryngology (ENT)',
  'Pain Management',
  'Gastroenterology',
  'Urology',
  'Plastic & Reconstructive',
  'Podiatry',
  'Neurosurgery / Spine',
  'Oral & Maxillofacial'
];

export default function SurgeonManagement({ activeFacility, facilities: _facilities = [], isSuperAdmin: propIsSuperAdmin }) {
  const [surgeonsList, setSurgeonsList] = useState([]);
  const [surgeriesList, setSurgeriesList] = useState([]);
  const [loading, setLoading] = useState(true);
  const [searchQuery, setSearchQuery] = useState('');
  const [specialtyFilter, setSpecialtyFilter] = useState('ALL');
  const [statusFilter, setStatusFilter] = useState('ALL'); // 'ALL' | 'ACTIVE' | 'INACTIVE'
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(15);
  const [sortField, setSortField] = useState('name');
  const [sortDirection, setSortDirection] = useState('asc');
  const [trendMode, setTrendMode] = useState('month'); // 'month' | 'year'
  const [periodFilter, setPeriodFilter] = useState('month'); // 'day' | 'week' | 'month' | 'year' | 'all'
  const [selectedDate, setSelectedDate] = useState(() => new Date().toISOString().slice(0, 10)); // YYYY-MM-DD

  // Modal State
  const [showOverview, setShowOverview] = useState(false);
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [modalTab, setModalTab] = useState('profile'); // 'profile' | 'affiliations' | 'privileges'
  const [editingSurgeon, setEditingSurgeon] = useState(null);
  const [submitting, setSubmitting] = useState(false);

  // Form State
  const [formData, setFormData] = useState({
    firstname: '',
    lastname: '',
    credentials: 'MD',
    specialty: 'Orthopedic Surgery',
    subspecialties: '',
    npi: '',
    license_number: '',
    phone: '',
    email: '',
    is_active: true,
    facility_id: ''
  });

  // Affiliations and Privileges for editing surgeon
  const [affiliations, setAffiliations] = useState([]);
  const [privileges, setPrivileges] = useState([]);

  const session = db.getSession();
  const _isSuperAdmin = propIsSuperAdmin !== undefined ? propIsSuperAdmin : (session?.role === 'super_admin');

  // Load surgeons
  const loadSurgeons = async () => {
    setLoading(true);
    try {
      const targetFac = activeFacility?.id || db.getActiveFacility()?.id;
      const [data, surgeriesData] = await Promise.all([
        db.getSurgeonsWithAffiliations(targetFac),
        typeof db.getSurgeries === 'function'
          ? db.getSurgeries(targetFac).catch(() => [])
          : Promise.resolve([])
      ]);
      setSurgeonsList(data || []);
      setSurgeriesList(Array.isArray(surgeriesData) ? surgeriesData : []);
    } catch (err) {
      console.error('Failed to load surgeons:', describeDataError(err));
      Swal.fire({
        title: 'Error Loading Directory',
        text: err.message || 'Could not fetch surgeon records from database.',
        icon: 'error'
      });
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadSurgeons();
  }, [activeFacility?.id]);

  // Load affiliations and privileges when editing
  const loadSurgeonDetails = async (surgeonId) => {
    if (!surgeonId) return;
    try {
      const [affData, privData] = await Promise.all([
        db.getSurgeonAffiliations(surgeonId),
        db.getSurgeonPrivileges(surgeonId, activeFacility?.id)
      ]);
      setAffiliations(affData || []);
      setPrivileges(privData || []);
    } catch (err) {
      console.warn('Could not load detailed affiliations/privileges:', err);
    }
  };

  // Open Add / Edit Modal
  const handleOpenAdd = () => {
    setEditingSurgeon(null);
    setFormData({
      firstname: '',
      lastname: '',
      credentials: 'MD',
      specialty: 'Orthopedic Surgery',
      subspecialties: '',
      npi: '',
      license_number: '',
      phone: '',
      email: '',
      is_active: true,
      facility_id: activeFacility?.id || db.getActiveFacility()?.id || ''
    });
    setAffiliations([]);
    setPrivileges([]);
    setModalTab('profile');
    setIsModalOpen(true);
  };

  const handleOpenEdit = (surgeon) => {
    setEditingSurgeon(surgeon);
    const subspecStr = Array.isArray(surgeon.subspecialties)
      ? surgeon.subspecialties.join(', ')
      : (surgeon.subspecialties || '');

    setFormData({
      firstname: surgeon.firstname || '',
      lastname: surgeon.lastname || '',
      credentials: surgeon.credentials || 'MD',
      specialty: surgeon.specialty || 'General Surgery',
      subspecialties: subspecStr,
      npi: surgeon.npi || '',
      license_number: surgeon.license_number || '',
      phone: surgeon.phone || '',
      email: surgeon.email || '',
      is_active: surgeon.is_active !== false,
      facility_id: surgeon.facility_id || activeFacility?.id || ''
    });
    setModalTab('profile');
    setIsModalOpen(true);
    loadSurgeonDetails(surgeon.id);
  };

  // Save Surgeon (Fail-Closed, zero synthetic fallback)
  const handleSaveSurgeon = async (e) => {
    e.preventDefault();

    const first = (formData.firstname || '').trim();
    const last = (formData.lastname || '').trim();
    const spec = (formData.specialty || '').trim();
    const creds = (formData.credentials || 'MD').trim();
    const lic = (formData.license_number || '').trim();
    const npiClean = (formData.npi || '').trim();
    const email = (formData.email || '').trim();
    const phone = (formData.phone || '').trim();

    if (!first) {
      Swal.fire('Validation Error', 'First Name is required.', 'warning');
      return;
    }
    if (!last) {
      Swal.fire('Validation Error', 'Last Name is required.', 'warning');
      return;
    }
    if (!spec) {
      Swal.fire('Validation Error', 'Primary Specialty is required.', 'warning');
      return;
    }
    if (!lic) {
      Swal.fire('Validation Error', 'State Medical License Number is required.', 'warning');
      return;
    }

    if (npiClean && !/^[0-9]{10}$/.test(npiClean)) {
      Swal.fire('Validation Error', 'National Provider Identifier (NPI) must be exactly 10 numeric digits.', 'warning');
      return;
    }

    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    if (email && !emailRegex.test(email)) {
      Swal.fire('Validation Error', 'Please enter a valid email address.', 'warning');
      return;
    }

    const subspecArray = formData.subspecialties
      ? formData.subspecialties.split(',').map(s => s.trim()).filter(Boolean)
      : [];

    const payload = {
      firstname: first,
      lastname: last,
      credentials: creds,
      specialty: spec,
      subspecialties: subspecArray,
      license_number: lic,
      npi: npiClean || null,
      phone: phone,
      email: email,
      is_active: Boolean(formData.is_active),
      facility_id: formData.facility_id || activeFacility?.id || db.getActiveFacility()?.id
    };

    setSubmitting(true);
    try {
      if (editingSurgeon) {
        await db.updateSurgeon(editingSurgeon.id, payload);
        Swal.fire({
          title: 'Surgeon Updated',
          text: `Dr. ${last} (${creds}) record has been updated successfully.`,
          icon: 'success',
          timer: 2000,
          showConfirmButton: false
        });
      } else {
        await db.addSurgeon(payload);
        Swal.fire({
          title: 'Surgeon Appointed',
          text: `Dr. ${last} (${creds}) has been added to the master directory.`,
          icon: 'success',
          timer: 2000,
          showConfirmButton: false
        });
      }
      setIsModalOpen(false);
      await loadSurgeons();
    } catch (err) {
      console.error('Surgeon save error:', err);
      Swal.fire({
        title: 'Database Error',
        text: `Operation failed: ${err.message || 'Database rejected the modification.'}`,
        icon: 'error'
      });
    } finally {
      setSubmitting(false);
    }
  };

  // Delete / Deactivate Surgeon (Fail-Closed)
  const handleDeleteSurgeon = async (surgeon) => {
    const displayName = `Dr. ${(surgeon.lastname || '').trim()} ${(surgeon.firstname || '').trim()}`.trim() || surgeon.name;

    const result = await Swal.fire({
      title: 'Delete Surgeon Record?',
      html: `Are you sure you want to delete <b>${displayName}</b>?<br/><br/><small style="color: var(--text-muted)">Note: Surgeons with scheduled or completed surgical cases cannot be deleted to preserve billing and audit compliance. Deactivate the record instead.</small>`,
      icon: 'warning',
      showCancelButton: true,
      confirmButtonColor: '#f43f5e',
      cancelButtoncolor: 'var(--text-secondary, #475569)',
      confirmButtonText: 'Yes, Delete Record'
    });

    if (!result.isConfirmed) return;

    try {
      await db.deleteSurgeon(surgeon.id);
      Swal.fire('Deleted', `${displayName} has been removed from directory.`, 'success');
      await loadSurgeons();
    } catch (err) {
      console.error('Surgeon delete failed:', err);
      const isFK = err.message?.includes('violates foreign key constraint') ||
                   err.code === '23503' ||
                   err.message?.includes('surgeries');

      if (isFK) {
        const deact = await Swal.fire({
          title: 'Cannot Delete Linked Record',
          text: `${displayName} is linked to surgical cases, block schedules, or procedural logs. Would you like to deactivate this surgeon profile instead?`,
          icon: 'info',
          showCancelButton: true,
          confirmButtonText: 'Deactivate Surgeon',
          cancelButtonText: 'Cancel'
        });

        if (deact.isConfirmed) {
          try {
            await db.updateSurgeon(surgeon.id, { is_active: false });
            Swal.fire('Deactivated', `${displayName} is now marked inactive.`, 'success');
            await loadSurgeons();
          } catch (deactErr) {
            Swal.fire('Error', `Deactivation failed: ${deactErr.message}`, 'error');
          }
        }
      } else {
        Swal.fire('Delete Failed', err.message || 'Database error occurred.', 'error');
      }
    }
  };

  // Export Surgeons Directory CSV
  const handleExportSurgeons = async () => {
    try {
      if (filteredSurgeons.length === 0) {
        Swal.fire('Export Notice', 'No surgeon records match the current view to export.', 'info');
        return;
      }

      const headers = ['Surgeon ID', 'UUID', 'NPI', 'License Number', 'Last Name', 'First Name', 'Credentials', 'Specialty', 'Email', 'Phone', 'Active'];
      const rows = filteredSurgeons.map(s => [
        s.id,
        s.surgeon_uuid || '',
        s.npi || '',
        s.license_number || '',
        `"${(s.lastname || '').replace(/"/g, '""')}"`,
        `"${(s.firstname || '').replace(/"/g, '""')}"`,
        s.credentials || 'MD',
        `"${(s.specialty || '').replace(/"/g, '""')}"`,
        s.email || '',
        s.phone || '',
        s.is_active !== false ? 'Active' : 'Inactive'
      ]);

      const csvContent = 'data:text/csv;charset=utf-8,' + [headers.join(','), ...rows.map(e => e.join(','))].join('\n');
      const encodedUri = encodeURI(csvContent);
      const link = document.createElement('a');
      link.setAttribute('href', encodedUri);
      link.setAttribute('download', `surgeons_directory_${new Date().toISOString().slice(0, 10)}.csv`);
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);

      // Audit telemetry log
      if (typeof db.logExportAuditEvent === 'function') {
        await db.logExportAuditEvent({
          export_type: 'SURGEON_DIRECTORY_EXPORT',
          record_count: filteredSurgeons.length,
          facility_id: activeFacility?.id || db.getActiveFacility()?.id
        });
      }
    } catch (err) {
      console.error('Export error:', err);
      Swal.fire('Export Failed', err.message, 'error');
    }
  };

  // Sorting
  const handleSort = (field) => {
    if (sortField === field) {
      setSortDirection(prev => prev === 'asc' ? 'desc' : 'asc');
    } else {
      setSortField(field);
      setSortDirection('asc');
    }
  };

  // Filtered & Sorted Surgeons
  const filteredSurgeons = useMemo(() => {
    return surgeonsList.filter(s => {
      const q = searchQuery.toLowerCase().trim();
      const name = `${s.firstname || ''} ${s.lastname || ''}`.toLowerCase();
      const npi = (s.npi || '').toLowerCase();
      const lic = (s.license_number || '').toLowerCase();
      const spec = (s.specialty || '').toLowerCase();
      const email = (s.email || '').toLowerCase();

      const matchesSearch = !q || name.includes(q) || npi.includes(q) || lic.includes(q) || spec.includes(q) || email.includes(q);
      const matchesSpec = specialtyFilter === 'ALL' || s.specialty === specialtyFilter;
      const matchesStatus = statusFilter === 'ALL' || (statusFilter === 'ACTIVE' ? s.is_active !== false : s.is_active === false);

      return matchesSearch && matchesSpec && matchesStatus;
    }).sort((a, b) => {
      let valA = '';
      let valB = '';

      if (sortField === 'name') {
        valA = `${a.lastname || ''} ${a.firstname || ''}`.toLowerCase();
        valB = `${b.lastname || ''} ${b.firstname || ''}`.toLowerCase();
      } else if (sortField === 'npi') {
        valA = (a.npi || a.license_number || '').toLowerCase();
        valB = (b.npi || b.license_number || '').toLowerCase();
      } else if (sortField === 'specialty') {
        valA = (a.specialty || '').toLowerCase();
        valB = (b.specialty || '').toLowerCase();
      }

      if (valA < valB) return sortDirection === 'asc' ? -1 : 1;
      if (valA > valB) return sortDirection === 'asc' ? 1 : -1;
      return 0;
    });
  }, [surgeonsList, searchQuery, specialtyFilter, statusFilter, sortField, sortDirection]);

  // Pagination
  const totalPages = Math.ceil(filteredSurgeons.length / pageSize) || 1;
  const paginatedSurgeons = useMemo(() => {
    const start = (page - 1) * pageSize;
    return filteredSurgeons.slice(start, start + pageSize);
  }, [filteredSurgeons, page, pageSize]);

  // Dynamic Executive Summary for Surgeon Directory (placed before early return to respect Rules of Hooks)
  const dashboardSummary = useMemo(() => {
    const totalCount = surgeonsList.length;
    const activeCount = surgeonsList.filter((s) => s.is_active !== false).length;
    const compliantCount = surgeonsList.filter((s) => s.npi && s.license_number).length;
    const compliancePct = totalCount > 0 ? Math.round((compliantCount / totalCount) * 100) : 0;

    // Specialty distribution
    const specMap = new Map();
    for (const s of surgeonsList) {
      const spec = (s.specialty || 'Unspecified').trim();
      specMap.set(spec, (specMap.get(spec) || 0) + 1);
    }

    // Surgery aggregation by surgeon name & month
    let totalCases = 0;
    let cancelledCases = 0;
    let totalMinsAll = 0;
    let totalRevAll = 0;
    let totalImplantAll = 0;
    const byDoc = new Map();
    const byMonth = new Map();
    const byYear = new Map();

    // Filter surgeries by selected period + selected date/month/year picker
    const anchorDate = selectedDate || new Date().toISOString().slice(0, 10);
    const anchorYear = anchorDate.slice(0, 4);
    const anchorMonth = anchorDate.slice(0, 7);
    const scopedSurgeries = periodFilter === 'all'
      ? surgeriesList
      : surgeriesList.filter((c) => {
          if (!c.date) return false;
          const dStr = String(c.date).slice(0, 10);
          if (periodFilter === 'day') return dStr === anchorDate;
          if (periodFilter === 'year') return dStr.slice(0, 4) === anchorYear;
          if (periodFilter === 'month') return dStr.slice(0, 7) === anchorMonth;
          if (periodFilter === 'week') {
            const diffDays = (new Date(anchorDate) - new Date(dStr)) / (1000 * 60 * 60 * 24);
            return diffDays >= 0 && diffDays < 7;
          }
          return true;
        });

    for (const c of scopedSurgeries) {
      const isCancelled = String(c.status || '').toLowerCase().includes('cancel');
      const docName = String(c.doctor_name || c.surgeon_name || '')
        .replace(/^Dr\.\s*/i, '')
        .replace(/\s*\([^)]*\)\s*$/, '')
        .trim();
      if (!docName) continue;
      if (!byDoc.has(docName)) {
        byDoc.set(docName, { name: docName, cases: 0, cancelled: 0, mins: 0, rev: 0, implant: 0, days: new Set() });
      }
      const entry = byDoc.get(docName);
      const mins = Math.max(0, Number(c.actual_duration_minutes || c.duration_minutes || 0));
      const rev = Math.max(0, Number(c.net_revenue || c.expected_reimbursement || c.estimated_revenue || c.revenue || 0));
      const implant = Math.max(0, Number(c.implant_cost || c.total_implant_cost || 0));
      const monthKey = c.date ? String(c.date).slice(0, 7) : '';
      const yearKey = c.date ? String(c.date).slice(0, 4) : '';

      if (isCancelled) {
        cancelledCases += 1;
        entry.cancelled += 1;
      } else {
        totalCases += 1;
        totalMinsAll += mins;
        totalRevAll += rev;
        totalImplantAll += implant;
        entry.cases += 1;
        entry.mins += mins;
        entry.rev += rev;
        entry.implant += implant;
        if (c.date) entry.days.add(String(c.date).slice(0, 10));
        if (monthKey) {
          if (!byMonth.has(monthKey)) byMonth.set(monthKey, { month: monthKey, cases: 0, mins: 0, rev: 0 });
          const m = byMonth.get(monthKey);
          m.cases += 1;
          m.mins += mins;
          m.rev += rev;
        }
        if (yearKey) {
          if (!byYear.has(yearKey)) byYear.set(yearKey, { year: yearKey, cases: 0, mins: 0, rev: 0 });
          const y = byYear.get(yearKey);
          y.cases += 1;
          y.mins += mins;
          y.rev += rev;
        }
      }
    }

    const totalAll = totalCases + cancelledCases;
    const cancellationRateNum = totalAll > 0 ? (cancelledCases / totalAll) * 100 : 0;
    const cancellationRate = cancellationRateNum.toFixed(1);
    const avgCasesPerSurgeon = activeCount > 0 ? Math.round(totalCases / activeCount) : 0;
    const avgContribPerOrHr = totalMinsAll > 0 && totalRevAll > 0
      ? Math.round(totalRevAll / (totalMinsAll / 60))
      : 0;
    const revCases = [...byDoc.values()].filter((d) => d.rev > 0 && d.mins > 0);
    const revTotalAll = revCases.reduce((s, d) => s + d.rev, 0);
    const minsWithRevAll = revCases.reduce((s, d) => s + d.mins, 0);
    const weightedAvgRevPerOrHr = minsWithRevAll > 0 ? Math.round(revTotalAll / (minsWithRevAll / 60)) : avgContribPerOrHr;
    const avgImplantPerCase = totalCases > 0 ? Math.round(totalImplantAll / totalCases) : 0;

    const topSurgeons = [...byDoc.values()]
      .filter((d) => d.cases > 0)
      .map((d) => {
        const dayCap = Math.max(1, d.days.size) * 540; // 9h standard OR day
        const utilPct = Math.min(100, Math.round((d.mins / dayCap) * 100));
        const totalDoc = d.cases + d.cancelled;
        const cancelPctNum = totalDoc > 0 ? (d.cancelled / totalDoc) * 100 : 0;
        const hrs = d.mins / 60;
        const contribPerCase = d.cases > 0 ? Math.round(d.rev / d.cases) : 0;
        const contribPerOrHr = hrs > 0 ? Math.round(d.rev / hrs) : 0;
        const implantPerCase = d.cases > 0 ? Math.round(d.implant / d.cases) : 0;
        return {
          ...d,
          utilPct,
          cancelPctNum,
          cancelPct: cancelPctNum.toFixed(1),
          contribPerCase,
          contribPerOrHr,
          implantPerCase
        };
      })
      .sort((a, b) => (b.contribPerOrHr - a.contribPerOrHr) || (b.cases - a.cases))
      .slice(0, 8);

    const avgUtilization = topSurgeons.length > 0
      ? Math.round(topSurgeons.reduce((sum, d) => sum + d.utilPct, 0) / topSurgeons.length)
      : 0;

    // Trend points by Month (last 6 active months) and by Year
    const monthNames = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
    const monthTrendPoints = [...byMonth.values()]
      .sort((a, b) => a.month.localeCompare(b.month))
      .slice(-6)
      .map((m) => {
        const [yy, mm] = m.month.split('-');
        const label = `${monthNames[Math.max(0, Number(mm) - 1)] || m.month} '${String(yy).slice(-2)}`;
        return { label, val: m.cases, cases: m.cases };
      });
    const yearTrendPoints = [...byYear.values()]
      .sort((a, b) => a.year.localeCompare(b.year))
      .map((y) => ({ label: y.year, val: y.cases, cases: y.cases }));
    const trendPoints = trendMode === 'year' ? yearTrendPoints : monthTrendPoints;

    // Dynamic Opportunity Levers
    const avgRevPerCase = totalCases > 0 && totalRevAll > 0 ? totalRevAll / totalCases : 1850;
    const cancelOpp = Math.round(Math.max(0, cancellationRateNum - 8) / 100 * totalAll * avgRevPerCase);
    const utilGapHrs = Math.max(0, (85 - avgUtilization) / 100 * (topSurgeons.length * 8 * 9));
    const utilOpp = Math.round(utilGapHrs * (avgContribPerOrHr > 0 ? avgContribPerOrHr : 1200));
    const implantOpp = Math.round(totalCases * avgImplantPerCase * 0.04);
    const blockOpp = Math.round(topSurgeons.filter((d) => d.utilPct < 75).length * 4 * 9 * (avgContribPerOrHr > 0 ? avgContribPerOrHr : 900));
    const totalOpp = cancelOpp + utilOpp + implantOpp + blockOpp;

    // Dynamic Block Allocation Recommendations
    const blockRecs = [...topSurgeons]
      .sort((a, b) => a.utilPct - b.utilPct)
      .slice(0, 3)
      .map((d, idx) => ({
        name: d.name,
        action: d.utilPct < 60
          ? `Consolidate underutilized block (${d.utilPct}% util)`
          : d.utilPct < 80
            ? `Shift +4 hrs to higher-yield cases (${d.utilPct}% util)`
            : `Add +1 half-day block / week (${d.utilPct}% util)`,
        impact: Math.round((idx === 0 ? 1 : idx === 1 ? 0.72 : 0.54) * Math.max(12000, Math.round(totalOpp * 0.14)))
      }));

    const hasRevenue = totalRevAll > 0;
    const comparisonSurgeons = topSurgeons.slice(0, 5);
    const comparisonMax = Math.max(1, ...comparisonSurgeons.map((d) => (hasRevenue ? d.contribPerOrHr : d.cases)));
    const comparisonAvg = hasRevenue
      ? weightedAvgRevPerOrHr
      : (comparisonSurgeons.length > 0
        ? Math.round(comparisonSurgeons.reduce((s, d) => s + d.cases, 0) / comparisonSurgeons.length)
        : 0);

    return {
      totalCount,
      activeCount,
      specialtyCount: specMap.size,
      compliancePct,
      compliantCount,
      totalCases,
      cancelledCases,
      cancellationRateNum,
      cancellationRate,
      avgCasesPerSurgeon,
      avgContribPerOrHr: weightedAvgRevPerOrHr,
      avgImplantPerCase,
      avgUtilization,
      topSurgeons,
      trendPoints,
      hasRevenue,
      cancelOpp,
      utilOpp,
      implantOpp,
      blockOpp,
      totalOpp,
      blockRecs,
      comparisonSurgeons,
      comparisonMax,
      comparisonAvg,
      periodLabel: periodFilter === 'all'
        ? 'All Time'
        : periodFilter === 'day'
          ? anchorDate
          : periodFilter === 'year'
            ? anchorYear
            : periodFilter === 'month'
              ? `${anchorMonth.slice(5, 7)}/${anchorMonth.slice(0, 4)}`
              : `7d ending ${anchorDate}`
    };
  }, [surgeonsList, surgeriesList, trendMode, periodFilter, selectedDate]);

  if (showOverview) {
    const totalCount = surgeonsList.length;
    const activeCount = surgeonsList.filter(s => s.is_active !== false).length;
    const inactiveCount = totalCount - activeCount;
    const withNpiCount = surgeonsList.filter(s => String(s.npi || '').trim().length > 0).length;
    const withLicenseCount = surgeonsList.filter(s => String(s.license_number || '').trim().length > 0).length;
    const withContactCount = surgeonsList.filter(s => String(s.email || '').trim() && String(s.phone || '').trim()).length;

    const specialtyMap = {};
    surgeonsList.forEach(s => {
      const spec = s.specialty || 'Unspecified';
      specialtyMap[spec] = (specialtyMap[spec] || 0) + 1;
    });
    const specialtyEntries = Object.entries(specialtyMap).sort((a, b) => b[1] - a[1]);
    const topSpecialty = specialtyEntries[0];
    const singleSurgeonSpecs = specialtyEntries.filter(([, count]) => count === 1).map(([name]) => name);

    const npiPct = totalCount ? Math.round((withNpiCount / totalCount) * 100) : 0;
    const licensePct = totalCount ? Math.round((withLicenseCount / totalCount) * 100) : 0;
    const contactPct = totalCount ? Math.round((withContactCount / totalCount) * 100) : 0;

    return (
      <div className="dashboard-card" style={{ display: 'flex', flexDirection: 'column', gap: '20px' }}>
        <div className="card-header" style={{ flexWrap: 'wrap', gap: '12px' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
            <button
              type="button"
              className="btn-header"
              onClick={() => setShowOverview(false)}
              style={{ display: 'flex', alignItems: 'center', gap: '6px' }}
            >
              <ArrowLeft size={14} /> Back to Surgeon Management
            </button>
            <button
              type="button"
              onClick={() => window.print()}
              style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', padding: '8px 14px', borderRadius: '8px', border: '1px solid var(--border-color, #cbd5e1)', background: 'var(--bg-card, #ffffff)', color: 'var(--text-primary, #334155)', fontWeight: '600', fontSize: '0.85rem', cursor: 'pointer', whiteSpace: 'nowrap', flexShrink: 0 }}
            >
              Print
            </button>
            <h3 className="card-title" style={{ display: 'flex', alignItems: 'center', gap: '8px', margin: 0 }}>
              <Sparkles size={18} style={{ color: 'var(--color-blue)' }} />
              <span>Surgeon Management — Overview &amp; AI Analysis</span>
            </h3>
          </div>
        </div>

        {/* Live Roster KPIs */}
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(185px, 1fr))', gap: '14px' }}>
          <div style={{ background: 'var(--bg-subtab)', border: '1px solid var(--border-card)', borderRadius: '10px', padding: '16px' }}>
            <div style={{ fontSize: '0.8125rem', fontWeight: 700, textTransform: 'uppercase', color: 'var(--text-secondary)' }}>Total Surgeons</div>
            <div style={{ fontSize: '1.55rem', fontWeight: 700, color: 'var(--text-primary)', marginTop: '4px' }}>{totalCount}</div>
            <div style={{ fontSize: '0.78rem', color: 'var(--text-secondary)', marginTop: '4px' }}>{activeCount} Active · {inactiveCount} Inactive</div>
          </div>
          <div style={{ background: 'var(--bg-subtab)', border: '1px solid var(--border-card)', borderRadius: '10px', padding: '16px' }}>
            <div style={{ fontSize: '0.8125rem', fontWeight: 700, textTransform: 'uppercase', color: 'var(--text-secondary)' }}>NPI &amp; License Readiness</div>
            <div style={{ fontSize: '1.55rem', fontWeight: 700, color: 'var(--color-green)', marginTop: '4px' }}>{npiPct}%</div>
            <div style={{ fontSize: '0.78rem', color: 'var(--text-secondary)', marginTop: '4px' }}>{withNpiCount}/{totalCount} NPI · {licensePct}% License</div>
          </div>
          <div style={{ background: 'var(--bg-subtab)', border: '1px solid var(--border-card)', borderRadius: '10px', padding: '16px' }}>
            <div style={{ fontSize: '0.8125rem', fontWeight: 700, textTransform: 'uppercase', color: 'var(--text-secondary)' }}>Contact Completeness</div>
            <div style={{ fontSize: '1.55rem', fontWeight: 700, color: 'var(--color-blue)', marginTop: '4px' }}>{contactPct}%</div>
            <div style={{ fontSize: '0.78rem', color: 'var(--text-secondary)', marginTop: '4px' }}>{withContactCount}/{totalCount} Email &amp; Phone</div>
          </div>
          <div style={{ background: 'var(--bg-subtab)', border: '1px solid var(--border-card)', borderRadius: '10px', padding: '16px' }}>
            <div style={{ fontSize: '0.8125rem', fontWeight: 700, textTransform: 'uppercase', color: 'var(--text-secondary)' }}>Top Specialty</div>
            <div style={{ fontSize: '1.2rem', fontWeight: 700, color: 'var(--text-primary)', marginTop: '6px' }}>{topSpecialty ? topSpecialty[0] : 'N/A'}</div>
            <div style={{ fontSize: '0.78rem', color: 'var(--text-secondary)', marginTop: '4px' }}>{topSpecialty ? `${topSpecialty[1]} surgeons (${Math.round((topSpecialty[1] / (totalCount || 1)) * 100)}%)` : 'No data'}</div>
          </div>
        </div>

        {/* Page Working Overview */}
        <div style={{ background: 'var(--bg-card)', border: '1px solid var(--border-card)', borderRadius: '10px', padding: '18px', display: 'flex', flexDirection: 'column', gap: '10px' }}>
          <h4 style={{ margin: 0, fontSize: '1rem', fontWeight: 700, color: 'var(--text-primary)' }}>How Surgeon Management Works</h4>
          <ul style={{ margin: 0, paddingLeft: '18px', color: 'var(--text-secondary)', fontSize: '0.875rem', lineHeight: 1.7 }}>
            <li><strong>Authoritative Provider Directory:</strong> Stores and manages all credentialed surgeons for the selected facility in Supabase (<code>surgeons</code> table).</li>
            <li><strong>Credentialing &amp; Compliance:</strong> Tracks NPI numbers, state medical licenses, credentials (MD/DO/DPM), primary specialty, and subspecialties.</li>
            <li><strong>Facility Affiliations &amp; Privileges:</strong> Links surgeons to facility-specific privileges and active/inactive status used across Scheduling, Block Schedules, and Financial Scorecards.</li>
            <li><strong>Search, Filter &amp; Export:</strong> Supports real-time search by name/NPI/license, filtering by specialty and status, and one-click CSV export.</li>
          </ul>
        </div>

        {/* AI Analysis */}
        <div style={{ background: 'var(--bg-card)', border: '1px solid rgba(37, 99, 235, 0.25)', borderRadius: '10px', padding: '18px', display: 'flex', flexDirection: 'column', gap: '12px' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
            <Sparkles size={17} style={{ color: 'var(--color-blue)' }} />
            <h4 style={{ margin: 0, fontSize: '1rem', fontWeight: 700, color: 'var(--text-primary)' }}>AI Roster &amp; Credentialing Analysis</h4>
          </div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: '10px', fontSize: '0.875rem', color: 'var(--text-secondary)', lineHeight: 1.6 }}>
            <div>
              <strong style={{ color: 'var(--text-primary)' }}>1. Specialty Concentration:</strong>{' '}
              {topSpecialty
                ? `${topSpecialty[0]} is the largest service line with ${topSpecialty[1]} of ${totalCount} surgeons (${Math.round((topSpecialty[1] / (totalCount || 1)) * 100)}%).`
                : 'No specialty data available yet.'}
            </div>
            <div>
              <strong style={{ color: 'var(--text-primary)' }}>2. Single-Surgeon Coverage Risk:</strong>{' '}
              {singleSurgeonSpecs.length > 0
                ? `${singleSurgeonSpecs.length} ${singleSurgeonSpecs.length === 1 ? 'specialty has' : 'specialties have'} only 1 assigned surgeon (${singleSurgeonSpecs.join(', ')}). Consider cross-credentialing backup coverage to prevent schedule gaps.`
                : 'All active specialties have multi-surgeon coverage.'}
            </div>
            <div>
              <strong style={{ color: 'var(--text-primary)' }}>3. Credentialing &amp; Directory Hygiene:</strong>{' '}
              {npiPct === 100 && licensePct === 100 && contactPct === 100
                ? '100% of surgeons have complete NPI, license, email, and phone records — ready for billing and scheduling.'
                : `${totalCount - withNpiCount} missing NPI, ${totalCount - withLicenseCount} missing license #, and ${totalCount - withContactCount} missing full contact details. Completing these prevents claim scrubbing holds.`}
            </div>
            <div>
              <strong style={{ color: 'var(--text-primary)' }}>4. Active Capacity Status:</strong>{' '}
              {inactiveCount > 0
                ? `${activeCount} surgeons are currently Active and ${inactiveCount} are Inactive. Review inactive profiles if block time needs reallocation.`
                : `All ${activeCount} surgeons in the directory are Active and available for OR block & case scheduling.`}
            </div>
          </div>
        </div>
      </div>
    );
  }

  const fmtUsd = (n) => `$${Math.round(Number(n) || 0).toLocaleString()}`;
  const oppTotalSafe = Math.max(1, dashboardSummary.totalOpp);
  const trendMax = Math.max(1, ...dashboardSummary.trendPoints.map((p) => p.val));
  const trendMin = dashboardSummary.trendPoints.length > 0 ? Math.min(...dashboardSummary.trendPoints.map((p) => p.val)) : 0;
  const trendSpan = Math.max(1, trendMax - trendMin);

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
      {/* 1. Hero Banner */}
      <div style={{
        background: 'linear-gradient(90deg, #059669 0%, #0f766e 55%, #064e3b 100%)',
        borderRadius: '14px',
        padding: '16px 20px',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'space-between',
        flexWrap: 'wrap',
        gap: '12px',
        color: '#ffffff',
        boxShadow: '0 6px 18px rgba(15, 23, 42, 0.18)'
      }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '14px', minWidth: 0 }}>
          <div style={{
            width: '38px',
            height: '38px',
            borderRadius: '10px',
            background: 'rgba(255,255,255,0.16)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            flexShrink: 0
          }}>
            <Sparkles size={20} color="#93c5fd" />
          </div>
          <div>
            <div style={{ fontSize: '1.35rem', fontWeight: 800, lineHeight: 1.15 }}>Surgeons</div>
            <div style={{ fontSize: '0.875rem', color: 'rgba(255,255,255,0.88)', marginTop: '2px' }}>
              Surgeon Performance Intelligence. Measure, compare, and optimize surgeon contribution, OR efficiency, supply use, and financial opportunities.
            </div>
          </div>
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
          <div style={{ display: 'inline-flex', background: 'rgba(255,255,255,0.14)', border: '1px solid rgba(255,255,255,0.22)', borderRadius: '10px', padding: '2px' }}>
            {[
              { id: 'day', label: 'Day' },
              { id: 'week', label: 'Week' },
              { id: 'month', label: 'Month' },
              { id: 'year', label: 'Year' },
              { id: 'all', label: 'All' }
            ].map((p) => (
              <button
                key={p.id}
                type="button"
                onClick={() => setPeriodFilter(p.id)}
                style={{
                  border: 'none',
                  borderRadius: '7px',
                  padding: '6px 11px',
                  fontSize: '0.8125rem',
                  fontWeight: 700,
                  cursor: 'pointer',
                  whiteSpace: 'nowrap',
                  flexShrink: 0,
                  background: periodFilter === p.id ? '#ffffff' : 'transparent',
                  color: periodFilter === p.id ? '#1e3a8a' : 'rgba(255,255,255,0.88)'
                }}
              >
                {p.label}
              </button>
            ))}
          </div>
          {periodFilter === 'month' && (
            <input
              type="month"
              value={selectedDate.slice(0, 7)}
              onChange={(e) => {
                if (e.target.value) setSelectedDate(`${e.target.value}-01`);
              }}
              style={{
                background: 'var(--bg-card, #ffffff)',
                color: 'var(--text-primary, #0f172a)',
                border: '1px solid rgba(255,255,255,0.3)',
                borderRadius: '8px',
                padding: '6px 9px',
                fontSize: '0.85rem',
                fontWeight: 700,
                cursor: 'pointer'
              }}
            />
          )}
          {(periodFilter === 'day' || periodFilter === 'week') && (
            <input
              type="date"
              value={selectedDate}
              onChange={(e) => {
                if (e.target.value) setSelectedDate(e.target.value);
              }}
              style={{
                background: 'var(--bg-card, #ffffff)',
                color: 'var(--text-primary, #0f172a)',
                border: '1px solid rgba(255,255,255,0.3)',
                borderRadius: '8px',
                padding: '6px 9px',
                fontSize: '0.85rem',
                fontWeight: 700,
                cursor: 'pointer'
              }}
            />
          )}
          {periodFilter === 'year' && (
            <input
              type="number"
              min="2020"
              max="2030"
              value={selectedDate.slice(0, 4)}
              onChange={(e) => {
                const yr = String(e.target.value || '').slice(0, 4);
                if (yr.length === 4) setSelectedDate(`${yr}-${selectedDate.slice(5, 10)}`);
              }}
              style={{
                width: '84px',
                background: 'var(--bg-card, #ffffff)',
                color: 'var(--text-primary, #0f172a)',
                border: '1px solid rgba(255,255,255,0.3)',
                borderRadius: '8px',
                padding: '6px 9px',
                fontSize: '0.85rem',
                fontWeight: 700
              }}
            />
          )}
          <button
            type="button"
            onClick={() => setShowOverview(true)}
            style={{
              background: 'rgba(255,255,255,0.14)',
              border: '1px solid rgba(255,255,255,0.28)',
              color: '#fff',
              borderRadius: '10px',
              padding: '8px 14px',
              fontSize: '0.85rem',
              fontWeight: 600,
              cursor: 'pointer',
              display: 'inline-flex',
              alignItems: 'center',
              gap: '8px',
              whiteSpace: 'nowrap',
              flexShrink: 0
            }}
          >
            <Sparkles size={14} />
            <span>Ask Assistant SHA…</span>
          </button>
        </div>
      </div>

      {/* 2. 6-Card KPI Strip */}
      <div style={{
        display: 'grid',
        gridTemplateColumns: 'repeat(auto-fit, minmax(195px, 1fr))',
        gap: '10px'
      }}>
        {[
          {
            label: 'Active Surgeons',
            value: dashboardSummary.activeCount,
            sub: `${dashboardSummary.totalCount} total in directory`,
            icon: Users,
            accent: '#0f766e'
          },
          {
            label: 'Avg Revenue / OR Hr',
            value: dashboardSummary.hasRevenue ? fmtUsd(dashboardSummary.avgContribPerOrHr) : 'N/A',
            sub: dashboardSummary.hasRevenue ? 'Weighted rev / OR hr' : 'No revenue on cases',
            icon: TrendingUp,
            accent: '#0284c7'
          },
          {
            label: 'Average Cancellation Rate',
            value: `${dashboardSummary.cancellationRate}%`,
            sub: `${dashboardSummary.cancelledCases} cancelled case(s)`,
            icon: XCircle,
            accent: dashboardSummary.cancellationRateNum > 10 ? '#dc2626' : '#059669'
          },
          {
            label: 'Average Utilization',
            value: `${dashboardSummary.avgUtilization}%`,
            sub: 'Based on 9h/day (540m)',
            icon: Clock,
            accent: dashboardSummary.avgUtilization >= 75 ? '#059669' : '#d97706'
          },
          {
            label: 'Cases per Surgeon',
            value: dashboardSummary.avgCasesPerSurgeon,
            sub: `${dashboardSummary.totalCases.toLocaleString()} total active cases`,
            icon: Activity,
            accent: '#0f766e'
          }
        ].map((kpi) => {
          const IconComp = kpi.icon;
          return (
            <div
              key={kpi.label}
              style={{
                background: 'var(--bg-card)',
                border: '1px solid var(--border-card)',
                borderRadius: '12px',
                padding: '12px 14px',
                display: 'flex',
                alignItems: 'flex-start',
                gap: '10px',
                boxShadow: '0 2px 6px rgba(15,23,42,0.04)'
              }}
            >
              <div style={{
                width: '32px',
                height: '32px',
                borderRadius: '8px',
                background: `${kpi.accent}18`,
                color: kpi.accent,
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                flexShrink: 0,
                marginTop: '2px'
              }}>
                <IconComp size={16} />
              </div>
              <div style={{ minWidth: 0 }}>
                <div style={{ fontSize: '0.8125rem', fontWeight: 600, color: 'var(--text-secondary)', lineHeight: 1.25 }}>
                  {kpi.label}
                </div>
                <div style={{ fontSize: '1.55rem', fontWeight: 800, color: 'var(--text-primary)', lineHeight: 1.2, marginTop: '3px' }}>
                  {kpi.value}
                </div>
                <div style={{ fontSize: '0.78rem', color: 'var(--text-muted)', marginTop: '2px', lineHeight: 1.3 }}>
                  {kpi.sub}
                </div>
              </div>
            </div>
          );
        })}
      </div>

      {/* 3. Middle Row: Surgeon Scorecard (left) + Opportunity & Trend (right) */}
      <div style={{
        display: 'grid',
        gridTemplateColumns: 'minmax(0, 1.95fr) minmax(300px, 1fr)',
        gap: '12px',
        alignItems: 'stretch'
      }}>
        {/* 3a. Surgeon Scorecard Table */}
        <div style={{
          background: 'var(--bg-card)',
          border: '1px solid var(--border-card)',
          borderRadius: '14px',
          padding: '16px',
          display: 'flex',
          flexDirection: 'column',
          gap: '10px'
        }}>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '8px' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
              <Users size={17} style={{ color: '#0f766e' }} />
              <span style={{ fontWeight: 800, fontSize: '1.02rem', color: 'var(--text-primary)' }}>
                Surgeon Scorecard
              </span>
              <span style={{ fontSize: '0.8125rem', color: 'var(--text-muted)' }}>
                (Ranked by {dashboardSummary.hasRevenue ? 'Revenue per OR Hour' : 'Case Volume'} · {dashboardSummary.periodLabel})
              </span>
            </div>
            <span style={{
              background: '#059669',
              color: '#fff',
              fontSize: '0.8125rem',
              fontWeight: 700,
              padding: '4px 10px',
              borderRadius: '999px',
              whiteSpace: 'nowrap',
              flexShrink: 0
            }}>
              All Surgeons ({dashboardSummary.activeCount})
            </span>
          </div>

          {dashboardSummary.topSurgeons.length === 0 ? (
            <div style={{ fontSize: '0.875rem', color: 'var(--text-muted)', padding: '24px 0', textAlign: 'center' }}>
              No surgical case activity found for this facility.
            </div>
          ) : (
            <div style={{ overflowX: 'auto', WebkitOverflowScrolling: 'touch' }}>
              <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.85rem' }}>
                <thead>
                  <tr style={{ color: 'var(--text-muted)', textAlign: 'left', borderBottom: '1px solid var(--border-card)', fontSize: '0.8125rem' }}>
                    <th style={{ padding: '7px 6px', fontWeight: 700 }}>#</th>
                    <th style={{ padding: '7px 6px', fontWeight: 700 }}>Surgeon</th>
                    <th style={{ padding: '7px 6px', fontWeight: 700, textAlign: 'right' }}>Cases</th>
                    <th style={{ padding: '7px 6px', fontWeight: 700, textAlign: 'right' }}>Rev / Case</th>
                    <th style={{ padding: '7px 6px', fontWeight: 700, textAlign: 'right' }}>Rev / OR Hr</th>
                    <th style={{ padding: '7px 6px', fontWeight: 700, textAlign: 'center' }}>Utilization</th>
                    <th style={{ padding: '7px 6px', fontWeight: 700, textAlign: 'right' }}>Cancel Rate</th>
                  </tr>
                </thead>
                <tbody>
                  {dashboardSummary.topSurgeons.map((doc, idx) => (
                    <tr key={doc.name} style={{ borderBottom: '1px solid var(--border-card)' }}>
                      <td style={{ padding: '8px 6px' }}>
                        <span style={{
                          display: 'inline-flex',
                          alignItems: 'center',
                          justifyContent: 'center',
                          width: '23px',
                          height: '23px',
                          borderRadius: '50%',
                          fontSize: '0.75rem',
                          fontWeight: 700,
                          background: idx < 3 ? '#16a34a' : '#60a5fa',
                          color: '#fff'
                        }}>
                          {idx + 1}
                        </span>
                      </td>
                      <td style={{ padding: '8px 6px', fontWeight: 700, color: 'var(--text-primary)', whiteSpace: 'nowrap' }}>
                        Dr. {doc.name}
                      </td>
                      <td style={{ padding: '8px 6px', textAlign: 'right', fontWeight: 600, color: 'var(--text-primary)' }}>
                        {doc.cases}
                      </td>
                      <td style={{ padding: '8px 6px', textAlign: 'right', fontWeight: 700, color: '#059669' }}>
                        {doc.contribPerCase > 0 ? fmtUsd(doc.contribPerCase) : '—'}
                      </td>
                      <td style={{ padding: '8px 6px', textAlign: 'right', fontWeight: 700, color: '#059669' }}>
                        {doc.contribPerOrHr > 0 ? fmtUsd(doc.contribPerOrHr) : '—'}
                      </td>
                      <td style={{ padding: '8px 6px', textAlign: 'center' }}>
                        <span style={{
                          display: 'inline-block',
                          minWidth: '46px',
                          padding: '3px 9px',
                          borderRadius: '999px',
                          fontSize: '0.8125rem',
                          fontWeight: 700,
                          background: doc.utilPct >= 80 ? 'rgba(37, 99, 235, 0.14)' : 'rgba(148, 163, 184, 0.2)',
                          color: doc.utilPct >= 80 ? '#0f766e' : 'var(--text-secondary)'
                        }}>
                          {doc.utilPct}%
                        </span>
                      </td>
                      <td style={{ padding: '8px 6px', textAlign: 'right', fontWeight: 600, color: doc.cancelPctNum > 10 ? '#dc2626' : 'var(--text-secondary)' }}>
                        {doc.cancelPct}%
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>

        {/* 3b. Right Stacked Column: Financial Opportunity + Performance Trend */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
          {/* Total Surgeon-Linked Financial Opportunity */}
          <div style={{
            background: 'linear-gradient(135deg, #064e3b 0%, #0f766e 100%)',
            borderRadius: '14px',
            padding: '16px',
            color: '#fff',
            display: 'flex',
            flexDirection: 'column',
            gap: '10px',
            flex: 1
          }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: '8px' }}>
              <div>
                <div style={{ fontSize: '0.85rem', fontWeight: 600, color: 'rgba(255,255,255,0.88)' }}>
                  Total Surgeon-Linked Financial Opportunity
                </div>
                <div style={{ fontSize: '1.8rem', fontWeight: 800, marginTop: '2px', lineHeight: 1.1 }}>
                  {fmtUsd(dashboardSummary.totalOpp)}
                </div>
                <div style={{ fontSize: '0.78rem', color: 'rgba(255,255,255,0.78)' }}>Annualized estimated EBITDA opportunity</div>
              </div>
              <div style={{
                background: 'rgba(16, 185, 129, 0.22)',
                border: '1px solid rgba(52, 211, 153, 0.4)',
                borderRadius: '8px',
                padding: '6px 10px',
                textAlign: 'center',
                flexShrink: 0
              }}>
                <div style={{ fontSize: '0.9rem', fontWeight: 800, color: '#6ee7b7' }}>Est.</div>
                <div style={{ fontSize: '0.75rem', color: 'rgba(255,255,255,0.85)' }}>Live Levers</div>
              </div>
            </div>

            {/* Segmented Bar */}
            <div style={{ display: 'flex', height: '8px', borderRadius: '999px', overflow: 'hidden', background: 'rgba(255,255,255,0.12)' }}>
              <div style={{ width: `${Math.round((dashboardSummary.cancelOpp / oppTotalSafe) * 100)}%`, background: '#34d399' }} />
              <div style={{ width: `${Math.round((dashboardSummary.utilOpp / oppTotalSafe) * 100)}%`, background: '#38bdf8' }} />
              <div style={{ width: `${Math.round((dashboardSummary.implantOpp / oppTotalSafe) * 100)}%`, background: '#f59e0b' }} />
              <div style={{ width: `${Math.round((dashboardSummary.blockOpp / oppTotalSafe) * 100)}%`, background: '#93c5fd' }} />
            </div>

            <div style={{ display: 'flex', flexDirection: 'column', gap: '6px', fontSize: '0.82rem' }}>
              {[
                { label: 'Reduce Cancellations (↓ to ~8.0%)', val: dashboardSummary.cancelOpp, color: '#34d399' },
                { label: 'Improve Utilization (↑ to ~85%)', val: dashboardSummary.utilOpp, color: '#38bdf8' },
                { label: 'Align Implant Use (↓ variance)', val: dashboardSummary.implantOpp, color: '#f59e0b' },
                { label: 'Optimize Block Allocation', val: dashboardSummary.blockOpp, color: '#93c5fd' }
              ].map((item) => (
                <div key={item.label} style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '6px' }}>
                  <span style={{ display: 'flex', alignItems: 'center', gap: '6px', color: 'rgba(255,255,255,0.88)' }}>
                    <span style={{ width: '8px', height: '8px', borderRadius: '2px', background: item.color, flexShrink: 0 }} />
                    {item.label}
                  </span>
                  <span style={{ fontWeight: 700 }}>{fmtUsd(item.val)}</span>
                </div>
              ))}
            </div>
          </div>

          {/* Surgeon Performance Trend */}
          <div style={{
            background: 'var(--bg-card)',
            border: '1px solid var(--border-card)',
            borderRadius: '14px',
            padding: '14px 16px',
            display: 'flex',
            flexDirection: 'column',
            gap: '8px'
          }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px' }}>
              <span style={{ fontWeight: 800, fontSize: '0.95rem', color: 'var(--text-primary)' }}>
                Cases Trend
              </span>
              <div style={{ display: 'inline-flex', background: 'rgba(148,163,184,0.16)', borderRadius: '8px', padding: '2px' }}>
                {['month', 'year'].map((mode) => (
                  <button
                    key={mode}
                    type="button"
                    onClick={() => setTrendMode(mode)}
                    style={{
                      border: 'none',
                      borderRadius: '6px',
                      padding: '4px 10px',
                      fontSize: '0.8125rem',
                      fontWeight: 700,
                      cursor: 'pointer',
                      whiteSpace: 'nowrap',
                      flexShrink: 0,
                      background: trendMode === mode ? '#0f766e' : 'transparent',
                      color: trendMode === mode ? '#fff' : 'var(--text-secondary)',
                      textTransform: 'capitalize'
                    }}
                  >
                    {mode}
                  </button>
                ))}
              </div>
            </div>
            {dashboardSummary.trendPoints.length === 0 ? (
              <div style={{ fontSize: '0.85rem', color: 'var(--text-muted)', padding: '18px 0', textAlign: 'center' }}>
                No {trendMode === 'year' ? 'yearly' : 'monthly'} case data yet.
              </div>
            ) : (
              <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
                <svg viewBox="0 0 240 92" style={{ width: '100%', height: '92px', overflow: 'visible' }}>
                  {[20, 45, 70].map((y) => (
                    <line key={y} x1="0" y1={y} x2="240" y2={y} stroke="rgba(148,163,184,0.25)" strokeDasharray="3 3" />
                  ))}
                  <polyline
                    fill="none"
                    stroke="#0f766e"
                    strokeWidth="2.5"
                    points={dashboardSummary.trendPoints.map((pt, i) => {
                      const x = dashboardSummary.trendPoints.length > 1
                        ? (i / (dashboardSummary.trendPoints.length - 1)) * 204 + 18
                        : 120;
                      const y = 68 - ((pt.val - trendMin) / trendSpan) * 44;
                      return `${x},${y}`;
                    }).join(' ')}
                  />
                  {dashboardSummary.trendPoints.map((pt, i) => {
                    const x = dashboardSummary.trendPoints.length > 1
                      ? (i / (dashboardSummary.trendPoints.length - 1)) * 204 + 18
                      : 120;
                    const y = 68 - ((pt.val - trendMin) / trendSpan) * 44;
                    return (
                      <g key={pt.label}>
                        <circle cx={x} cy={y} r="3.5" fill="#0f766e" />
                        <text x={x} y={Math.max(10, y - 7)} textAnchor="middle" fontSize="9" fontWeight="700" fill="var(--text-primary)">{pt.cases}</text>
                        <text x={x} y="86" textAnchor="middle" fontSize="9" fill="var(--text-muted)">{pt.label}</text>
                      </g>
                    );
                  })}
                </svg>
                <div style={{ textAlign: 'right', flexShrink: 0 }}>
                  <div style={{ fontSize: '1.45rem', fontWeight: 800, color: 'var(--text-primary)' }}>
                    {dashboardSummary.totalCases.toLocaleString()}
                  </div>
                  <div style={{ fontSize: '0.78rem', color: 'var(--text-muted)' }}>
                    Total Cases
                  </div>
                </div>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* 4. Bottom 3-Column Row: Comparison + Block Recommendations + Top Opportunity */}
      <div style={{
        display: 'grid',
        gridTemplateColumns: 'repeat(auto-fit, minmax(280px, 1fr))',
        gap: '12px'
      }}>
        {/* 4a. Surgeon Comparison */}
        <div style={{
          background: 'var(--bg-card)',
          border: '1px solid var(--border-card)',
          borderRadius: '14px',
          padding: '16px',
          display: 'flex',
          flexDirection: 'column',
          gap: '10px'
        }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <span style={{ fontWeight: 800, fontSize: '0.95rem', color: 'var(--text-primary)' }}>
              Surgeon Comparison
            </span>
            <span style={{ fontSize: '0.78rem', color: 'var(--text-muted)' }}>
              {dashboardSummary.hasRevenue ? 'Rev / OR Hr' : 'Case Volume'}
            </span>
          </div>
          {dashboardSummary.comparisonSurgeons.length === 0 ? (
            <div style={{ fontSize: '0.85rem', color: 'var(--text-muted)', padding: '16px 0' }}>No surgeon data yet.</div>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '8px', position: 'relative' }}>
              {dashboardSummary.comparisonSurgeons.map((d) => {
                const metricVal = dashboardSummary.hasRevenue ? d.contribPerOrHr : d.cases;
                const widthPct = Math.max(8, Math.round((metricVal / dashboardSummary.comparisonMax) * 100));
                return (
                  <div key={d.name} style={{ display: 'grid', gridTemplateColumns: '135px 68px 1fr', alignItems: 'center', gap: '8px', fontSize: '0.85rem' }}>
                    <span title={`Dr. ${d.name}`} style={{ fontWeight: 600, color: 'var(--text-primary)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                      Dr. {d.name}
                    </span>
                    <span style={{ fontWeight: 700, color: 'var(--text-primary)', textAlign: 'right' }}>
                      {dashboardSummary.hasRevenue ? fmtUsd(metricVal) : metricVal}
                    </span>
                    <div style={{ height: '14px', background: 'rgba(148,163,184,0.16)', borderRadius: '6px', overflow: 'hidden' }}>
                      <div style={{
                        width: `${widthPct}%`,
                        height: '100%',
                        borderRadius: '6px',
                        background: 'linear-gradient(90deg, #0f766e, #059669)'
                      }} />
                    </div>
                  </div>
                );
              })}
              <div style={{ display: 'flex', justifyContent: 'flex-end', marginTop: '4px' }}>
                <span style={{
                  fontSize: '0.8125rem',
                  fontWeight: 700,
                  color: 'var(--color-teal, #0f766e)',
                  background: 'rgba(37,99,235,0.1)',
                  border: '1px solid rgba(37,99,235,0.25)',
                  padding: '3px 10px',
                  borderRadius: '999px',
                  whiteSpace: 'nowrap'
                }}>
                  ASC Avg: {dashboardSummary.hasRevenue ? fmtUsd(dashboardSummary.comparisonAvg) : `${dashboardSummary.comparisonAvg} cases`}
                </span>
              </div>
            </div>
          )}
        </div>

        {/* 4b. Block Allocation Recommendations */}
        <div style={{
          background: 'var(--bg-card)',
          border: '1px solid var(--border-card)',
          borderRadius: '14px',
          padding: '16px',
          display: 'flex',
          flexDirection: 'column',
          gap: '10px'
        }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px' }}>
            <span style={{ fontWeight: 800, fontSize: '0.95rem', color: 'var(--text-primary)' }}>
              Block Allocation Recommendations
            </span>
            <button
              type="button"
              onClick={() => setShowOverview(true)}
              style={{
                background: 'none',
                border: '1px solid var(--border-card)',
                borderRadius: '8px',
                padding: '4px 10px',
                fontSize: '0.8125rem',
                fontWeight: 600,
                color: '#0f766e',
                cursor: 'pointer',
                whiteSpace: 'nowrap',
                flexShrink: 0
              }}
            >
              View Details →
            </button>
          </div>
          {dashboardSummary.blockRecs.length === 0 ? (
            <div style={{ fontSize: '0.85rem', color: 'var(--text-muted)', padding: '16px 0' }}>No recommendations yet.</div>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
              {dashboardSummary.blockRecs.map((rec, idx) => (
                <div key={rec.name} style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: '10px',
                  padding: '8px 10px',
                  borderRadius: '10px',
                  background: 'rgba(148,163,184,0.08)'
                }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '8px', minWidth: 0 }}>
                    <span style={{
                      width: '24px',
                      height: '24px',
                      borderRadius: '50%',
                      background: idx === 0 ? '#16a34a' : idx === 1 ? '#0284c7' : '#0f766e',
                      color: '#fff',
                      fontSize: '0.75rem',
                      fontWeight: 700,
                      display: 'inline-flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      flexShrink: 0
                    }}>
                      {idx + 1}
                    </span>
                    <div style={{ minWidth: 0 }}>
                      <div style={{ fontSize: '0.875rem', fontWeight: 700, color: 'var(--text-primary)' }}>Dr. {rec.name}</div>
                      <div style={{ fontSize: '0.78rem', color: 'var(--text-secondary)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{rec.action}</div>
                    </div>
                  </div>
                  <div style={{
                    background: 'rgba(16, 185, 129, 0.14)',
                    color: '#059669',
                    padding: '4px 9px',
                    borderRadius: '8px',
                    textAlign: 'right',
                    flexShrink: 0
                  }}>
                    <div style={{ fontSize: '0.82rem', fontWeight: 800 }}>+ {fmtUsd(rec.impact)}</div>
                    <div style={{ fontSize: '0.75rem' }}>Annual Est.</div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* 4c. Top Opportunity Highlight Card */}
        <div style={{
          background: 'linear-gradient(155deg, #065f46 0%, #047857 55%, #064e3b 100%)',
          borderRadius: '14px',
          padding: '16px',
          color: '#fff',
          display: 'flex',
          flexDirection: 'column',
          justifyContent: 'space-between',
          gap: '12px'
        }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: '8px' }}>
            <div>
              <div style={{ display: 'flex', alignItems: 'center', gap: '6px', fontWeight: 800, fontSize: '1rem' }}>
                <Sparkles size={16} color="#a7f3d0" />
                <span>Top Opportunity</span>
              </div>
              <div style={{ fontSize: '0.85rem', color: 'rgba(255,255,255,0.88)', marginTop: '4px', lineHeight: 1.4 }}>
                Standardize implant use and reduce cancellation rates for underperforming blocks.
              </div>
            </div>
            <div style={{
              background: 'rgba(16, 185, 129, 0.22)',
              border: '1px solid rgba(52, 211, 153, 0.4)',
              borderRadius: '8px',
              padding: '6px 10px',
              textAlign: 'center',
              flexShrink: 0
            }}>
              <div style={{ fontSize: '0.75rem', color: 'rgba(255,255,255,0.85)' }}>EBITDA Impact</div>
              <div style={{ fontSize: '0.95rem', fontWeight: 800, color: '#6ee7b7' }}>+ {fmtUsd(dashboardSummary.cancelOpp || dashboardSummary.utilOpp)}</div>
            </div>
          </div>

          <div style={{ display: 'flex', flexDirection: 'column', gap: '6px', fontSize: '0.84rem', color: 'rgba(255,255,255,0.92)' }}>
            <div>✓ Reduce cancellation rate from {dashboardSummary.cancellationRate}% → 8.0% ({fmtUsd(dashboardSummary.cancelOpp)})</div>
            <div>✓ Improve OR utilization from {dashboardSummary.avgUtilization}% → 85% ({fmtUsd(dashboardSummary.utilOpp)})</div>
            <div>✓ Optimize implant variance &amp; supply alignment ({fmtUsd(dashboardSummary.implantOpp)})</div>
          </div>

          <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
            <button
              type="button"
              onClick={() => setShowOverview(true)}
              style={{
                background: '#fff',
                color: '#065f46',
                border: 'none',
                borderRadius: '999px',
                padding: '7px 15px',
                fontSize: '0.85rem',
                fontWeight: 700,
                cursor: 'pointer',
                whiteSpace: 'nowrap',
                flexShrink: 0
              }}
            >
              Take Action →
            </button>
          </div>
        </div>
      </div>

      {/* 5. Existing ASC Surgeon Directory & Credentialing Table */}
      <div className="dashboard-card" style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
      {/* Header & Controls */}
      <div className="card-header" style={{ marginBottom: '4px', flexWrap: 'wrap', gap: '12px' }}>
        <h3 className="card-title" style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
          <UserCheck size={18} style={{ color: 'var(--color-blue)' }} />
          <span>ASC Surgeon Directory & Credentialing</span>
          <span style={{
            fontSize: '0.78rem',
            padding: '2px 9px',
            borderRadius: '12px',
            backgroundColor: 'rgba(59, 130, 246, 0.1)',
            color: 'var(--color-blue)',
            fontWeight: '600',
            whiteSpace: 'nowrap'
          }}>
            Phase 35 Model
          </span>
        </h3>

        <div style={{ display: 'flex', gap: '10px', alignItems: 'center', flexWrap: 'wrap' }}>
          <span style={{ fontSize: '0.8125rem', color: 'var(--text-muted)' }}>
            Showing {filteredSurgeons.length} of {surgeonsList.length} surgeons
          </span>

          {/* Search Bar */}
          <div style={{ position: 'relative' }}>
            <Search size={14} style={{ position: 'absolute', left: '10px', top: '10px', color: 'var(--text-muted)' }} />
            <input
              type="text"
              placeholder="Search by name, NPI, license, specialty..."
              className="date-range-selector"
              style={{ paddingLeft: '30px', width: '250px' }}
              value={searchQuery}
              onChange={(e) => {
                setSearchQuery(e.target.value);
                setPage(1);
              }}
            />
          </div>

          {/* Specialty Filter */}
          <select
            className="date-range-selector"
            style={{ width: '160px' }}
            value={specialtyFilter}
            onChange={(e) => {
              setSpecialtyFilter(e.target.value);
              setPage(1);
            }}
          >
            <option value="ALL">All Specialties</option>
            {SURGICAL_SPECIALTIES.map(spec => (
              <option key={spec} value={spec}>{spec}</option>
            ))}
          </select>

          {/* Status Filter */}
          <select
            className="date-range-selector"
            style={{ width: '130px' }}
            value={statusFilter}
            onChange={(e) => {
              setStatusFilter(e.target.value);
              setPage(1);
            }}
          >
            <option value="ALL">All Status</option>
            <option value="ACTIVE">Active Only</option>
            <option value="INACTIVE">Inactive Only</option>
          </select>

          {searchQuery && (
            <button
              className="btn-header"
              onClick={() => { setSearchQuery(''); setPage(1); }}
              style={{ minWidth: 'fit-content', whiteSpace: 'nowrap', flexShrink: 0, fontSize: '0.85rem' }}
            >
              Clear
            </button>
          )}

          <button
            className="btn-header"
            onClick={handleExportSurgeons}
            style={{ display: 'flex', alignItems: 'center', gap: '6px', minWidth: 'fit-content', whiteSpace: 'nowrap', flexShrink: 0, fontSize: '0.85rem' }}
          >
            <Download size={14} /> Download CSV
          </button>


          <button
            className="btn-header btn-primary"
            onClick={handleOpenAdd}
            style={{ display: 'flex', alignItems: 'center', gap: '6px', minWidth: 'fit-content', whiteSpace: 'nowrap', flexShrink: 0, fontSize: '0.85rem' }}
          >
            <Plus size={14} /> Add Surgeon
          </button>
        </div>
      </div>

      {/* Directory Table */}
      <div className="custom-table-container" style={{ overflowX: 'auto', WebkitOverflowScrolling: 'touch', width: '100%' }}>
        <table className="custom-table">
          <thead>
            <tr>
              <th onClick={() => handleSort('npi')} style={{ cursor: 'pointer', userSelect: 'none' }}>
                NPI / License {sortField === 'npi' ? (sortDirection === 'asc' ? '▲' : '▼') : ''}
              </th>
              <th onClick={() => handleSort('name')} style={{ cursor: 'pointer', userSelect: 'none' }}>
                Surgeon Name {sortField === 'name' ? (sortDirection === 'asc' ? '▲' : '▼') : ''}
              </th>
              <th onClick={() => handleSort('specialty')} style={{ cursor: 'pointer', userSelect: 'none' }}>
                Specialty & Subspecialties {sortField === 'specialty' ? (sortDirection === 'asc' ? '▲' : '▼') : ''}
              </th>
              <th>Email</th>
              <th>Phone</th>
              <th style={{ textAlign: 'center' }}>Status</th>
              <th style={{ textAlign: 'center' }}>Actions</th>
            </tr>
          </thead>
          <tbody>
            {loading ? (
              <tr>
                <td colSpan="7" style={{ textAlign: 'center', padding: '36px', color: 'var(--text-muted)' }}>
                  Loading surgeon records...
                </td>
              </tr>
            ) : paginatedSurgeons.length > 0 ? (
              paginatedSurgeons.map(surgeon => {
                const fullName = `Dr. ${(surgeon.lastname || '').trim()} ${(surgeon.firstname || '').trim()}`.trim();
                const initial = surgeon.lastname ? surgeon.lastname.trim().charAt(0) : (surgeon.firstname ? surgeon.firstname.trim().charAt(0) : '?');
                const subspecStr = Array.isArray(surgeon.subspecialties) && surgeon.subspecialties.length > 0
                  ? surgeon.subspecialties.join(', ')
                  : null;

  return (
                  <tr key={surgeon.id} className="clickable-row">
                    <td>
                      <div style={{ display: 'flex', flexDirection: 'column', gap: '2px' }}>
                        <span style={{ fontWeight: '600', fontFamily: 'monospace', color: 'var(--color-blue)', letterSpacing: '0.5px' }}>
                          {surgeon.npi ? `NPI: ${surgeon.npi}` : surgeon.license_number}
                        </span>
                        {surgeon.npi && surgeon.license_number && (
                          <span style={{ fontSize: '0.78rem', color: 'var(--text-muted)' }}>
                            Lic: {surgeon.license_number}
                          </span>
                        )}
                      </div>
                    </td>
                    <td style={{ fontWeight: '600', color: 'var(--text-primary)' }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                        <div style={{
                          width: '32px',
                          height: '32px',
                          borderRadius: '50%',
                          backgroundColor: 'rgba(59, 130, 246, 0.12)',
                          color: 'var(--color-blue)',
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'center',
                          fontSize: '0.85rem',
                          fontWeight: '700',
                          border: '1px solid rgba(59, 130, 246, 0.25)'
                        }}>
                          {initial}
                        </div>
                        <div>
                          <div>{fullName} {surgeon.credentials && <span style={{ fontSize: '0.78rem', color: 'var(--text-muted)' }}>({typeof surgeon.credentials === 'string' ? surgeon.credentials : (surgeon.credentials?.credential_type || 'MD')})</span>}</div>
                          {surgeon.surgeon_uuid && (
                            <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)', fontFamily: 'monospace' }}>
                              UUID: {surgeon.surgeon_uuid.slice(0, 8)}...
                            </div>
                          )}
                        </div>
                      </div>
                    </td>
                    <td>
                      <div style={{ display: 'flex', flexDirection: 'column' }}>
                        <span style={{ fontWeight: '500' }}>{surgeon.specialty}</span>
                        {subspecStr && (
                          <span style={{ fontSize: '0.78rem', color: 'var(--text-muted)' }}>
                            {subspecStr}
                          </span>
                        )}
                      </div>
                    </td>
                    <td style={{ fontSize: '0.86rem' }}>{surgeon.email || '—'}</td>
                    <td style={{ whiteSpace: 'nowrap', fontSize: '0.86rem' }}>{surgeon.phone || '—'}</td>
                    <td style={{ textAlign: 'center' }}>
                      <span className={`case-badge ${surgeon.is_active !== false ? 'case-badge-completed' : 'case-badge-cancelled'}`}>
                        {surgeon.is_active !== false ? 'Active' : 'Inactive'}
                      </span>
                    </td>
                    <td>
                      <div style={{ display: 'flex', gap: '6px', justifyContent: 'center' }}>
                        <button
                          onClick={() => handleOpenEdit(surgeon)}
                          className="btn-header"
                          style={{ padding: '4px 8px', minWidth: 'auto', display: 'flex', alignItems: 'center', gap: '4px', border: '1px solid rgba(59, 130, 246, 0.3)', color: 'var(--color-blue)' }}
                          title="Edit Surgeon & View Privileges"
                        >
                          <Edit size={13} />
                        </button>
                        <button
                          onClick={() => handleDeleteSurgeon(surgeon)}
                          className="btn-header"
                          style={{ padding: '4px 8px', minWidth: 'auto', display: 'flex', alignItems: 'center', gap: '4px', border: '1px solid rgba(244, 63, 94, 0.3)', color: 'var(--color-red)' }}
                          title="Delete / Deactivate Surgeon"
                        >
                          <Trash2 size={13} />
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })
            ) : (
              <tr>
                <td colSpan="7" style={{ textAlign: 'center', padding: '48px 24px', color: 'var(--text-muted)' }}>
                  <UserCheck size={36} style={{ opacity: 0.2, marginBottom: '12px' }} />
                  <div style={{ fontSize: '0.95rem', fontWeight: '600' }}>No surgeons found</div>
                  <div style={{ fontSize: '0.85rem', marginTop: '4px' }}>Try clearing your search query or filters</div>
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>

      {/* Pagination Footer */}
      <div className="table-footer" style={{
        display: 'flex',
        justifyContent: 'space-between',
        alignItems: 'center',
        padding: '12px 16px',
        borderTop: '1px solid var(--border-color)',
        fontSize: '0.85rem',
        color: 'var(--text-secondary)'
      }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
          <span>Page {page} of {totalPages}</span>
          <select
            value={pageSize}
            onChange={(e) => {
              setPageSize(Number(e.target.value));
              setPage(1);
            }}
            className="date-range-selector"
            style={{ padding: '4px 8px', fontSize: '0.85rem' }}
          >
            <option value={10}>10 per page</option>
            <option value={15}>15 per page</option>
            <option value={25}>25 per page</option>
            <option value={50}>50 per page</option>
          </select>
        </div>

        <div style={{ display: 'flex', gap: '6px' }}>
          <button
            className="btn-header"
            onClick={() => setPage(prev => Math.max(1, prev - 1))}
            disabled={page === 1}
            style={{ opacity: page === 1 ? 0.5 : 1, cursor: page === 1 ? 'not-allowed' : 'pointer', whiteSpace: 'nowrap', flexShrink: 0 }}
          >
            Previous
          </button>
          <button
            className="btn-header"
            onClick={() => setPage(prev => Math.min(totalPages, prev + 1))}
            disabled={page >= totalPages}
            style={{ opacity: page >= totalPages ? 0.5 : 1, cursor: page >= totalPages ? 'not-allowed' : 'pointer', whiteSpace: 'nowrap', flexShrink: 0 }}
          >
            Next
          </button>
        </div>
      </div>

      {/* Surgeon Modal (Profile, Affiliations, Privileges) */}
      {isModalOpen && (
        <div className="modal-overlay" style={{ display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
          <div className="modal-content" style={{ width: '680px', maxWidth: '95vw', maxHeight: '90vh', overflowY: 'auto' }}>
            <div className="modal-header" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', borderBottom: '1px solid var(--border-color)', paddingBottom: '12px' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                <UserCheck size={18} style={{ color: 'var(--color-blue)' }} />
                <h3 style={{ margin: 0, fontSize: '1.1rem', fontWeight: '600' }}>
                  {editingSurgeon ? `Edit Profile: Dr. ${editingSurgeon.lastname}` : 'Appoint New Surgeon'}
                </h3>
              </div>
              <button onClick={() => setIsModalOpen(false)} style={{ background: 'none', border: 'none', cursor: 'pointer', color: 'var(--text-muted)' }}>
                <X size={18} />
              </button>
            </div>

            {/* Modal Tabs if editing existing surgeon */}
            {editingSurgeon && (
              <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap', borderBottom: '1px solid var(--border-color)', padding: '12px 0' }}>
                <button
                  type="button"
                  className={`btn-header ${modalTab === 'profile' ? 'btn-primary' : ''}`}
                  style={{ whiteSpace: 'nowrap', flexShrink: 0 }}
                  onClick={() => setModalTab('profile')}
                >
                  General Profile
                </button>
                <button
                  type="button"
                  className={`btn-header ${modalTab === 'affiliations' ? 'btn-primary' : ''}`}
                  style={{ whiteSpace: 'nowrap', flexShrink: 0 }}
                  onClick={() => setModalTab('affiliations')}
                >
                  <Building2 size={13} style={{ marginRight: '4px' }} />
                  Facility Affiliations ({affiliations.length})
                </button>
                <button
                  type="button"
                  className={`btn-header ${modalTab === 'privileges' ? 'btn-primary' : ''}`}
                  style={{ whiteSpace: 'nowrap', flexShrink: 0 }}
                  onClick={() => setModalTab('privileges')}
                >
                  <Award size={13} style={{ marginRight: '4px' }} />
                  CPT Privileges ({privileges.length})
                </button>
              </div>
            )}

            {modalTab === 'profile' && (
              <form onSubmit={handleSaveSurgeon} style={{ display: 'flex', flexDirection: 'column', gap: '14px', paddingTop: '16px' }}>
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '12px' }}>
                  <div>
                    <label style={{ fontSize: '0.8125rem', fontWeight: '600', color: 'var(--text-secondary)' }}>First Name *</label>
                    <input
                      type="text"
                      className="date-range-selector"
                      style={{ width: '100%', marginTop: '4px' }}
                      value={formData.firstname}
                      onChange={(e) => setFormData({ ...formData, firstname: e.target.value })}
                      required
                    />
                  </div>
                  <div>
                    <label style={{ fontSize: '0.8125rem', fontWeight: '600', color: 'var(--text-secondary)' }}>Last Name *</label>
                    <input
                      type="text"
                      className="date-range-selector"
                      style={{ width: '100%', marginTop: '4px' }}
                      value={formData.lastname}
                      onChange={(e) => setFormData({ ...formData, lastname: e.target.value })}
                      required
                    />
                  </div>
                </div>

                <div style={{ display: 'grid', gridTemplateColumns: '1fr 2fr', gap: '12px' }}>
                  <div>
                    <label style={{ fontSize: '0.8125rem', fontWeight: '600', color: 'var(--text-secondary)' }}>Credentials *</label>
                    <select
                      className="date-range-selector"
                      style={{ width: '100%', marginTop: '4px' }}
                      value={formData.credentials}
                      onChange={(e) => setFormData({ ...formData, credentials: e.target.value })}
                    >
                      {CREDENTIAL_OPTIONS.map(c => <option key={c} value={c}>{c}</option>)}
                    </select>
                  </div>
                  <div>
                    <label style={{ fontSize: '0.8125rem', fontWeight: '600', color: 'var(--text-secondary)' }}>Primary Specialty *</label>
                    <select
                      className="date-range-selector"
                      style={{ width: '100%', marginTop: '4px' }}
                      value={formData.specialty}
                      onChange={(e) => setFormData({ ...formData, specialty: e.target.value })}
                    >
                      {SURGICAL_SPECIALTIES.map(s => <option key={s} value={s}>{s}</option>)}
                    </select>
                  </div>
                </div>

                <div>
                  <label style={{ fontSize: '0.8125rem', fontWeight: '600', color: 'var(--text-secondary)' }}>
                    Subspecialties (comma-separated)
                  </label>
                  <input
                    type="text"
                    placeholder="e.g. Total Joint Reconstruction, Sports Medicine, Arthroscopy"
                    className="date-range-selector"
                    style={{ width: '100%', marginTop: '4px' }}
                    value={formData.subspecialties}
                    onChange={(e) => setFormData({ ...formData, subspecialties: e.target.value })}
                  />
                </div>

                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '12px' }}>
                  <div>
                    <label style={{ fontSize: '0.8125rem', fontWeight: '600', color: 'var(--text-secondary)' }}>
                      10-Digit NPI Number
                    </label>
                    <input
                      type="text"
                      maxLength={10}
                      placeholder="10-digit NPI"
                      className="date-range-selector"
                      style={{ width: '100%', marginTop: '4px' }}
                      value={formData.npi}
                      onChange={(e) => setFormData({ ...formData, npi: e.target.value.replace(/\D/g, '') })}
                    />
                  </div>
                  <div>
                    <label style={{ fontSize: '0.8125rem', fontWeight: '600', color: 'var(--text-secondary)' }}>
                      State Medical License *
                    </label>
                    <input
                      type="text"
                      placeholder="e.g. MD-99021"
                      className="date-range-selector"
                      style={{ width: '100%', marginTop: '4px' }}
                      value={formData.license_number}
                      onChange={(e) => setFormData({ ...formData, license_number: e.target.value })}
                      required
                    />
                  </div>
                </div>

                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '12px' }}>
                  <div>
                    <label style={{ fontSize: '0.8125rem', fontWeight: '600', color: 'var(--text-secondary)' }}>Email</label>
                    <input
                      type="email"
                      placeholder="surgeon@practice.com"
                      className="date-range-selector"
                      style={{ width: '100%', marginTop: '4px' }}
                      value={formData.email}
                      onChange={(e) => setFormData({ ...formData, email: e.target.value })}
                    />
                  </div>
                  <div>
                    <label style={{ fontSize: '0.8125rem', fontWeight: '600', color: 'var(--text-secondary)' }}>Phone</label>
                    <input
                      type="tel"
                      placeholder="(239) 555-0199"
                      className="date-range-selector"
                      style={{ width: '100%', marginTop: '4px' }}
                      value={formData.phone}
                      onChange={(e) => setFormData({ ...formData, phone: e.target.value })}
                    />
                  </div>
                </div>

                <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginTop: '6px' }}>
                  <input
                    type="checkbox"
                    id="is_active_checkbox"
                    checked={formData.is_active}
                    onChange={(e) => setFormData({ ...formData, is_active: e.target.checked })}
                    style={{ cursor: 'pointer' }}
                  />
                  <label htmlFor="is_active_checkbox" style={{ fontSize: '0.86rem', fontWeight: '500', cursor: 'pointer' }}>
                    Active Status (Eligible for case scheduling and block reservations)
                  </label>
                </div>

                <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '10px', marginTop: '16px', borderTop: '1px solid var(--border-color)', paddingTop: '14px' }}>
                  <button
                    type="button"
                    className="btn-header"
                    style={{ whiteSpace: 'nowrap', flexShrink: 0 }}
                    onClick={() => setIsModalOpen(false)}
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    className="btn-header btn-primary"
                    style={{ whiteSpace: 'nowrap', flexShrink: 0 }}
                    disabled={submitting}
                  >
                    {submitting ? 'Saving...' : (editingSurgeon ? 'Update Surgeon' : 'Create Surgeon')}
                  </button>
                </div>
              </form>
            )}

            {modalTab === 'affiliations' && (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '16px', paddingTop: '16px' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '8px' }}>
                  <span style={{ fontSize: '0.9rem', fontWeight: '600' }}>
                    Multi-Center Hospital & ASC Appointments
                  </span>
                  <span style={{ fontSize: '0.78rem', color: 'var(--text-muted)' }}>
                    Managed in Migration 013 (1NF Affiliations)
                  </span>
                </div>

                {affiliations.length > 0 ? (
                  <div className="custom-table-container" style={{ overflowX: 'auto', WebkitOverflowScrolling: 'touch' }}>
                    <table className="custom-table">
                      <thead>
                        <tr>
                          <th>Facility</th>
                          <th>Appointment</th>
                          <th>Privileges Effective</th>
                          <th>Privileges Expiry</th>
                          <th>Status</th>
                        </tr>
                      </thead>
                      <tbody>
                        {affiliations.map(aff => (
                          <tr key={aff.id}>
                            <td style={{ fontWeight: '600' }}>{aff.facilities?.name || aff.facility_id}</td>
                            <td>{aff.appointment_type || 'Active'}</td>
                            <td>{aff.privileges_effective_date || aff.appointment_start_date || '—'}</td>
                            <td>{aff.privileges_expiry_date || 'No Expiry'}</td>
                            <td>
                              <span className={`case-badge ${aff.is_active ? 'case-badge-completed' : 'case-badge-cancelled'}`}>
                                {aff.is_active ? 'Active' : 'Expired'}
                              </span>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                ) : (
                  <div style={{ padding: '32px 16px', textAlign: 'center', backgroundColor: 'rgba(255, 255, 255, 0.02)', borderRadius: '8px' }}>
                    <Building2 size={28} style={{ opacity: 0.3, marginBottom: '8px' }} />
                    <div style={{ fontSize: '0.92rem', fontWeight: '600' }}>No Secondary Affiliations Found</div>
                    <div style={{ fontSize: '0.8125rem', color: 'var(--text-muted)', marginTop: '4px' }}>
                      This surgeon is currently assigned to primary facility #{editingSurgeon?.facility_id}.
                    </div>
                  </div>
                )}
              </div>
            )}

            {modalTab === 'privileges' && (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '16px', paddingTop: '16px' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '8px' }}>
                  <span style={{ fontSize: '0.9rem', fontWeight: '600' }}>
                    Procedural CPT Privileges & Authorizations
                  </span>
                  <span style={{ fontSize: '0.78rem', color: 'var(--text-muted)' }}>
                    Scoped to Facility Privileges Committee
                  </span>
                </div>

                {privileges.length > 0 ? (
                  <div className="custom-table-container" style={{ overflowX: 'auto', WebkitOverflowScrolling: 'touch' }}>
                    <table className="custom-table">
                      <thead>
                        <tr>
                          <th>CPT Code</th>
                          <th>Description</th>
                          <th>Level</th>
                          <th>Expiration Date</th>
                          <th>Status</th>
                        </tr>
                      </thead>
                      <tbody>
                        {privileges.map(priv => (
                          <tr key={priv.id}>
                            <td style={{ fontWeight: '600', fontFamily: 'monospace' }}>
                              {priv.cpt_codes?.code || priv.cpt_code_id}
                            </td>
                            <td>{priv.cpt_codes?.description || 'Procedural Privilege'}</td>
                            <td>{priv.privilege_level || 'Full'}</td>
                            <td>{priv.expiration_date || 'Indefinite'}</td>
                            <td>
                              <span className={`case-badge ${priv.is_active ? 'case-badge-completed' : 'case-badge-cancelled'}`}>
                                {priv.is_active ? 'Authorized' : 'Suspended'}
                              </span>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                ) : (
                  <div style={{ padding: '32px 16px', textAlign: 'center', backgroundColor: 'rgba(255, 255, 255, 0.02)', borderRadius: '8px' }}>
                    <Award size={28} style={{ opacity: 0.3, marginBottom: '8px' }} />
                    <div style={{ fontSize: '0.92rem', fontWeight: '600' }}>No Specific CPT Privileges Logged</div>
                    <div style={{ fontSize: '0.8125rem', color: 'var(--text-muted)', marginTop: '4px' }}>
                      Surgeon operates under broad specialty privileges for {editingSurgeon?.specialty}.
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      )}
      </div>
    </div>
  );
}
