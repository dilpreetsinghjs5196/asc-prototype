import React, { useState } from 'react';
import { Upload, FileText, CheckCircle, AlertTriangle, Loader } from 'lucide-react';
import * as XLSX from 'xlsx';
import { supabase, db } from '../lib/supabase';
import { QUARTER_OPTIONS, getQuarterDateBounds, getDayBeforeIso } from '../utils/cptPricingVersion';
import { detectCptHeaderAndColumns, parseCptRowsWithMapping } from '../utils/cptFileParser';
import './CPTUpload.css';

const CPTUpload = () => {
  const [file, setFile] = useState(null);
  const [rawSheetRows, setRawSheetRows] = useState([]);
  const [detectedColumns, setDetectedColumns] = useState([]);
  const [dataStartRow, setDataStartRow] = useState(4);
  const [colMapping, setColMapping] = useState({
    codeCol: 0,
    descriptionCol: 1,
    reimbursementCol: 5,
    grossChargeCol: -1
  });
  const [data, setData] = useState([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);
  const [success, setSuccess] = useState(false);
  const [progress, setProgress] = useState(0);
  const [targetYear, setTargetYear] = useState(() => new Date().getFullYear());
  const [targetQuarter, setTargetQuarter] = useState(() => `Q${Math.ceil((new Date().getMonth() + 1) / 3)}`);
  const [effectiveDate, setEffectiveDate] = useState(() => getQuarterDateBounds(new Date().getFullYear(), `Q${Math.ceil((new Date().getMonth() + 1) / 3)}`)?.effectiveDate || new Date().toISOString().split('T')[0]);
  const [terminationDate, setTerminationDate] = useState(() => getQuarterDateBounds(new Date().getFullYear(), `Q${Math.ceil((new Date().getMonth() + 1) / 3)}`)?.terminationDate || '');

  const rebuildPreview = (rows, startRow, mapping, eff, term) => {
    const parsedData = parseCptRowsWithMapping(rows, {
      dataStartRow: startRow,
      mapping,
      effectiveDate: eff,
      terminationDate: term || null
    });
    setData(parsedData);
  };

  const applyQuarterPreset = (yr, q) => {
    setTargetYear(yr);
    setTargetQuarter(q);
    const bounds = getQuarterDateBounds(yr, q);
    if (bounds) {
      setEffectiveDate(bounds.effectiveDate);
      setTerminationDate(bounds.terminationDate);
      if (rawSheetRows.length > 0) {
        rebuildPreview(rawSheetRows, dataStartRow, colMapping, bounds.effectiveDate, bounds.terminationDate);
      }
    }
  };

  const handleMappingChange = (field, nextIdx) => {
    const updated = { ...colMapping, [field]: Number(nextIdx) };
    setColMapping(updated);
    if (rawSheetRows.length > 0) {
      rebuildPreview(rawSheetRows, dataStartRow, updated, effectiveDate, terminationDate);
    }
  };

  const handleFileUpload = (e) => {
    const selectedFile = e.target.files[0];
    if (selectedFile) {
      setFile(selectedFile);
      parseExcel(selectedFile);
    }
  };

  const parseExcel = (file) => {
    setLoading(true);
    setError(null);
    setSuccess(false);

    const reader = new FileReader();
    reader.onload = (e) => {
      try {
        const buffer = e.target.result;
        const workbook = XLSX.read(buffer, { type: 'array' });
        
        const sheetName = workbook.SheetNames[0];
        const worksheet = workbook.Sheets[sheetName];
        
        const rawData = XLSX.utils.sheet_to_json(worksheet, { header: 1, defval: '' });
        const detected = detectCptHeaderAndColumns(rawData);
        setRawSheetRows(rawData);
        setDetectedColumns(detected.columns);
        setDataStartRow(detected.dataStartRow);
        setColMapping(detected.mapping);

        const parsedData = parseCptRowsWithMapping(rawData, {
          dataStartRow: detected.dataStartRow,
          mapping: detected.mapping,
          effectiveDate,
          terminationDate: terminationDate || null
        });

        setData(parsedData);
        setLoading(false);
      } catch (err) {
        console.error("Error parsing Excel:", err);
        setError("Failed to parse the Excel file. Please ensure it has the correct format.");
        setLoading(false);
      }
    };
    reader.readAsArrayBuffer(file);
  };

  const handleUploadToDB = async () => {
    if (data.length === 0) return;
    
    setLoading(true);
    setError(null);
    setSuccess(false);
    setProgress(0);
    
    try {
      const activeFacility = db.getActiveFacility()?.id || null;
      const effectiveDateStr = effectiveDate || new Date().toISOString().split('T')[0];
      const priorDay = getDayBeforeIso(effectiveDateStr) || new Date(Date.now() - 86400000).toISOString().split('T')[0];
      const termDateStr = terminationDate || null;

      // Fetch existing codes in chunks to identify rate changes & prior versions
      const existingMap = {};
      const chunkSize = 200;
      
      for (let i = 0; i < data.length; i += chunkSize) {
        const chunk = data.slice(i, i + chunkSize);
        const codes = chunk.map(d => d.code);
        
        const { data: existingRecords } = await supabase
          .from('cpt_codes')
          .select('id, code, description, category, procedure_group, body_part, cost, reimbursement, gross_charge, termination_date, effective_date')
          .in('code', codes)
          .order('effective_date', { ascending: false });
          
        if (existingRecords) {
          existingRecords.forEach(record => {
            if (!existingMap[record.code]) {
              existingMap[record.code] = record;
            }
          });
        }
      }

      // Fetch max ID to maintain sequence compatibility
      const { data: maxIdData } = await supabase
        .from('cpt_codes')
        .select('id')
        .order('id', { ascending: false })
        .limit(1);
        
      let nextId = maxIdData && maxIdData.length > 0 ? maxIdData[0].id + 1 : 1;

      // 1. Terminate previous versions that are currently active
      const codesToTerminate = [];
      data.forEach(item => {
        const existing = existingMap[item.code];
        if (existing && !existing.termination_date) {
          codesToTerminate.push(existing.id);
        }
      });

      if (codesToTerminate.length > 0) {
        for (let i = 0; i < codesToTerminate.length; i += 200) {
          const chunkIds = codesToTerminate.slice(i, i + 200);
          await supabase
            .from('cpt_codes')
            .update({ termination_date: priorDay, is_active: false })
            .in('id', chunkIds);
        }
      }

      // 2. Insert new versions in chunks with 350% gross charge rule
      const payloads = data.map(item => {
        const existing = existingMap[item.code] || {};
        return {
          id: nextId++,
          facility_id: activeFacility, // NULL for global standard catalog or tenant facility
          is_active: true,
          turnover_time: 30,
          procedure_group: item.procedure_group || existing.procedure_group || (item.category ? `${item.category} Procedures` : 'General Procedures'),
          category: item.category || existing.category || 'General',
          body_part: item.body_part || existing.body_part || null,
          code: item.code,
          description: item.description || existing.description || '',
          reimbursement: item.reimbursement !== null ? item.reimbursement : (existing.reimbursement ?? 0),
          // Enforce whole-dollar 350% gross charge rule
          gross_charge: item.gross_charge ? item.gross_charge : Math.round(Number(item.reimbursement || 0) * 3.5),
          effective_date: effectiveDateStr,
          termination_date: termDateStr,
          version_year: String(effectiveDateStr).slice(0, 4),
          cost: existing.cost !== undefined ? existing.cost : 0,
          original_filename: file?.name || 'CPT_EXCEL_UPLOAD'
        };
      });

      let insertedCount = 0;
      for (let i = 0; i < payloads.length; i += chunkSize) {
        const batch = payloads.slice(i, i + chunkSize);
        const { error: insertError } = await supabase.from('cpt_codes').insert(batch);
        if (insertError) {
          console.error("Batch insert error:", insertError);
          throw insertError;
        }
        insertedCount += batch.length;
        setProgress(Math.round((insertedCount / payloads.length) * 100));
      }
      
      setSuccess(true);
      setData([]);
      setFile(null);
    } catch (err) {
      console.error("Database upload error:", err);
      setError("Failed to upload data to the database: " + (err.message || String(err)));
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="cpt-upload-container p-6">
      <div className="card">
        <div className="card-header">
          <h3>Upload Quarterly CPT Fee Schedule (Excel / CSV)</h3>
        </div>
        <div className="card-body">
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: '12px', alignItems: 'flex-end', marginBottom: '16px', padding: '12px', borderRadius: '8px', background: 'rgba(13, 148, 136, 0.06)', border: '1px solid rgba(13, 148, 136, 0.25)' }}>
            <div style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
              <label style={{ fontSize: '0.8125rem', fontWeight: 700, color: 'var(--text-secondary)' }}>Year</label>
              <input
                type="number"
                min="2020"
                max="2035"
                value={targetYear}
                onChange={(e) => applyQuarterPreset(Number(e.target.value) || targetYear, targetQuarter)}
                style={{ width: '90px', padding: '6px 8px', borderRadius: '6px', border: '1px solid var(--border-color)' }}
              />
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
              <label style={{ fontSize: '0.8125rem', fontWeight: 700, color: 'var(--text-secondary)' }}>Quarter Preset</label>
              <div style={{ display: 'flex', gap: '4px' }}>
                {QUARTER_OPTIONS.map((opt) => (
                  <button
                    key={opt.quarter}
                    type="button"
                    onClick={() => applyQuarterPreset(targetYear, opt.quarter)}
                    style={{
                      padding: '6px 10px',
                      borderRadius: '6px',
                      fontSize: '0.8125rem',
                      fontWeight: 700,
                      cursor: 'pointer',
                      border: `1px solid ${targetQuarter === opt.quarter ? '#0d9488' : 'var(--border-color)'}`,
                      background: targetQuarter === opt.quarter ? '#0d9488' : 'var(--bg-card, #fff)',
                      color: targetQuarter === opt.quarter ? '#fff' : 'var(--text-primary)'
                    }}
                  >
                    {opt.quarter}
                  </button>
                ))}
              </div>
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
              <label style={{ fontSize: '0.8125rem', fontWeight: 700, color: 'var(--text-secondary)' }}>Effective Date</label>
              <input
                type="date"
                value={effectiveDate}
                onChange={(e) => {
                  const val = e.target.value;
                  setEffectiveDate(val);
                  if (rawSheetRows.length > 0) rebuildPreview(rawSheetRows, dataStartRow, colMapping, val, terminationDate);
                }}
                style={{ padding: '6px 8px', borderRadius: '6px', border: '1px solid var(--border-color)' }}
              />
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
              <label style={{ fontSize: '0.8125rem', fontWeight: 700, color: 'var(--text-secondary)' }}>Termination Date</label>
              <input
                type="date"
                value={terminationDate}
                onChange={(e) => {
                  const val = e.target.value;
                  setTerminationDate(val);
                  if (rawSheetRows.length > 0) rebuildPreview(rawSheetRows, dataStartRow, colMapping, effectiveDate, val);
                }}
                style={{ padding: '6px 8px', borderRadius: '6px', border: '1px solid var(--border-color)' }}
              />
            </div>
          </div>
          <div className="upload-section">
            <input
              type="file"
              id="file-upload"
              accept=".xlsx, .xls, .csv"
              onChange={handleFileUpload}
              className="hidden-input"
            />
            <label htmlFor="file-upload" className="upload-dropzone">
              <Upload size={32} className="upload-icon" />
              <h4>{file ? file.name : "Click or drag to upload"}</h4>
              <p>Supports .xlsx, .xls, and .csv formats</p>
            </label>
          </div>

          {loading && (
            <div className="status-message loading" style={{ flexDirection: 'column', alignItems: 'flex-start', gap: '1rem' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                <Loader className="spin" size={18} /> Processing...
              </div>
              {progress > 0 && (
                <div style={{ width: '100%' }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: '0.5rem', fontSize: '0.875rem' }}>
                    <span>Uploading to database</span>
                    <span>{progress}%</span>
                  </div>
                  <div style={{ width: '100%', height: '8px', backgroundColor: 'rgba(59, 130, 246, 0.2)', borderRadius: '4px', overflow: 'hidden' }}>
                    <div style={{ width: `${progress}%`, height: '100%', backgroundColor: '#3b82f6', transition: 'width 0.2s' }}></div>
                  </div>
                </div>
              )}
            </div>
          )}

          {error && (
            <div className="status-message error">
              <AlertTriangle size={18} /> {error}
            </div>
          )}

          {success && (
            <div className="status-message success">
              <CheckCircle size={18} /> Data successfully uploaded to database!
            </div>
          )}

          {detectedColumns.length > 0 && !loading && !success && (
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: '12px', alignItems: 'flex-end', marginTop: '14px', marginBottom: '10px', padding: '12px', borderRadius: '8px', background: 'var(--bg-subtab, #f8fafc)', border: '1px solid var(--border-color)' }}>
              {[
                { key: 'codeCol', label: 'Code Column', allowNone: false },
                { key: 'descriptionCol', label: 'Description Column', allowNone: true },
                { key: 'reimbursementCol', label: 'Reimbursement ($) Column', allowNone: true },
                { key: 'grossChargeCol', label: 'Gross Charge ($) Column', allowNone: true, noneLabel: 'Auto (350% × Reimbursement)' }
              ].map((cfg) => (
                <div key={cfg.key} style={{ display: 'flex', flexDirection: 'column', gap: '4px', minWidth: '165px', flex: '1 1 165px' }}>
                  <label style={{ fontSize: '0.78rem', fontWeight: 700, color: 'var(--text-secondary)' }}>{cfg.label}</label>
                  <select
                    value={colMapping[cfg.key]}
                    onChange={(e) => handleMappingChange(cfg.key, e.target.value)}
                    style={{ padding: '6px 8px', borderRadius: '6px', border: '1px solid var(--border-color)', background: 'var(--bg-card, #fff)', color: 'var(--text-primary)', fontSize: '0.8125rem' }}
                  >
                    {cfg.allowNone && <option value={-1}>{cfg.noneLabel || '— None —'}</option>}
                    {detectedColumns.map((col) => (
                      <option key={col.index} value={col.index}>
                        Col {col.letter}: {col.header.slice(0, 32)}
                      </option>
                    ))}
                  </select>
                </div>
              ))}
            </div>
          )}

          {data.length > 0 && !loading && !success && (
            <div className="preview-section">
              <div className="preview-header">
                <h4>Preview Data ({data.length} records found)</h4>
                <button 
                  className="btn btn-primary"
                  onClick={handleUploadToDB}
                >
                  <FileText size={16} /> Import to Database
                </button>
              </div>
              
              <div className="table-container table-responsive">
                <table className="preview-table">
                  <thead>
                    <tr>
                      <th>Code</th>
                      <th>Description</th>
                      <th>Reimbursement ($)</th>
                      <th>Gross Charge ($)</th>
                      <th>Effective Date</th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.slice(0, 10).map((row, idx) => (
                      <tr key={idx}>
                        <td>{row.code}</td>
                        <td>{row.description || <span style={{ color: 'var(--text-muted)', fontStyle: 'italic' }}>— (select Description column above)</span>}</td>
                        <td>{row.reimbursement !== null ? row.reimbursement.toFixed(2) : '-'}</td>
                        <td>{row.gross_charge !== null ? row.gross_charge.toFixed(2) : '-'}</td>
                        <td>{row.effective_date}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                {data.length > 10 && (
                  <div className="table-footer">
                    Showing first 10 rows of {data.length} total.
                  </div>
                )}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};

export default CPTUpload;
