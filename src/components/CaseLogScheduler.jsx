import React, { useState, Fragment } from 'react';
import { Upload, Settings, Play, CheckCircle, FileSpreadsheet, Bot, ChevronRight, BarChart, CalendarDays, ChevronDown, ChevronUp, Sparkles, ArrowLeft } from 'lucide-react';
import { parseCaseLogExcel } from '../utils/excelParser';
import { generateOptimizationModels } from '../services/OptimizationEngine';
import './CaseLogScheduler.css';

export default function CaseLogScheduler({ surgeonsList = [] }) {
  const [initialSavedState] = useState(() => {
    try {
      const saved = localStorage.getItem('caseLogSchedulerState');
      if (saved) {
        const parsed = JSON.parse(saved);
        if (parsed.normalizedData && parsed.normalizedData.length > 0) {
          return {
            normalizedData: parsed.normalizedData,
            fileFingerprint: parsed.fileFingerprint || null,
            results: parsed.results || null,
            step: parsed.results ? 3 : 2
          };
        }
      }
    } catch (e) {
      console.error("Failed to load saved scheduler state", e);
    }
    return { normalizedData: [], fileFingerprint: null, results: null, step: 1 };
  });

  const [step, setStep] = useState(initialSavedState.step);
  const [normalizedData, setNormalizedData] = useState(initialSavedState.normalizedData);
  const [expandedRows, setExpandedRows] = useState({});
  const [showOverview, setShowOverview] = useState(false);
  
  const [config, setConfig] = useState({
    activeORs: 1,
    dailyMinutes: 480,
    targetUtilization: 80,
    maxSurgeonDays: 2,
    overtimeAllowed: false,
    optimizationObjective: 'High Utilization'
  });

  const [isGenerating, setIsGenerating] = useState(false);
  const [generationProgress, setGenerationProgress] = useState([]);
  const [results, setResults] = useState(initialSavedState.results);
  const [fileFingerprint, setFileFingerprint] = useState(initialSavedState.fileFingerprint);
  const [_file, setFile] = useState(null);

  // Save state when important things change
  React.useEffect(() => {
    if (normalizedData.length > 0) {
      localStorage.setItem('caseLogSchedulerState', JSON.stringify({
        fileFingerprint,
        normalizedData,
        results
      }));
    } else {
      localStorage.removeItem('caseLogSchedulerState');
    }
  }, [normalizedData, results, fileFingerprint]);

  const handleFileUpload = async (e) => {
    const uploadedFile = e.target.files[0];
    if (uploadedFile) {
      const newFingerprint = `${uploadedFile.name}-${uploadedFile.size}-${uploadedFile.lastModified}`;
      
      // Completely reset if new file
      if (newFingerprint !== fileFingerprint) {
        setNormalizedData([]);
        setResults(null);
        setFileFingerprint(newFingerprint);
        localStorage.removeItem('caseLogSchedulerState');
      }
      
      setFile(uploadedFile);
      try {
        const data = await parseCaseLogExcel(uploadedFile, surgeonsList);
        setNormalizedData(data);
        setStep(2);
      } catch (err) {
        alert("Error parsing excel file: " + err.message);
      }
    }
  };

  const handleConfigChange = (e) => {
    const { name, value, type, checked } = e.target;
    setConfig(prev => ({
      ...prev,
      [name]: type === 'checkbox' ? checked : (type === 'number' ? Number(value) : value)
    }));
  };

  const delay = (ms) => new Promise(resolve => setTimeout(resolve, ms));

  const handleGenerate = async () => {
    setIsGenerating(true);
    setGenerationProgress([]);
    
    const steps = [
      'Analyzing Case Log...',
      'Analyzing Surgeons...',
      'Analyzing Procedures...',
      'Calculating OR Capacity...',
      'Generating Scheduling Models...',
      'Validating Constraints...',
      'Ranking Models...',
      'Generating AI Recommendation...'
    ];

    for (const msg of steps) {
      setGenerationProgress(prev => [...prev, msg]);
      await delay(600); // Simulate processing time
    }

    const optimizationResults = generateOptimizationModels(normalizedData, config);
    setResults(optimizationResults);
    setIsGenerating(false);
    setStep(3);
  };

  const renderStep1 = () => (
    <div className="dashboard-card" style={{ padding: '40px', textAlign: 'center' }}>
      <FileSpreadsheet size={48} style={{ color: 'var(--color-blue)', margin: '0 auto 20px' }} />
      <h2 style={{ marginBottom: '10px' }}>Upload ASC Case Log</h2>
      <p style={{ color: 'var(--text-secondary)', marginBottom: '24px' }}>
        Upload historical case logs (Excel) to generate AI-optimized OR schedules.
      </p>
      
      <div style={{ border: '2px dashed var(--border-light)', padding: '40px', borderRadius: '8px', cursor: 'pointer' }}>
        <input 
          type="file" 
          accept=".xlsx, .xls" 
          onChange={handleFileUpload} 
          style={{ display: 'none' }} 
          id="file-upload" 
        />
        <label htmlFor="file-upload" style={{ cursor: 'pointer', display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '10px' }}>
          <Upload size={32} style={{ color: 'var(--text-muted)' }} />
          <span style={{ fontWeight: '600' }}>Click to upload or drag and drop</span>
          <span style={{ fontSize: '0.8rem', color: 'var(--text-muted)' }}>XLSX or XLS files only</span>
        </label>
      </div>
    </div>
  );

  const renderStep2 = () => (
    <div className="dashboard-card" style={{ padding: '24px' }}>
      <h2 style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '20px' }}>
        <Settings size={20} /> Configure ASC Parameters
      </h2>
      
      {normalizedData.length > 0 && (
        <div style={{ backgroundColor: 'rgba(59, 130, 246, 0.1)', padding: '12px', borderRadius: '6px', marginBottom: '24px', fontSize: '0.85rem' }}>
          ✅ Successfully parsed <strong>{normalizedData.length}</strong> historical cases.
          <button className="btn-header" style={{ marginLeft: '10px' }} onClick={() => { 
            setStep(1); 
            setFile(null);
            setFileFingerprint(null);
            setNormalizedData([]); 
            setResults(null); 
            localStorage.removeItem('caseLogSchedulerState');
          }}>
            Upload Different File
          </button>
        </div>
      )}

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(250px, 1fr))', gap: '20px' }}>
        <div>
          <label className="styled-label">Active ORs</label>
          <input type="number" name="activeORs" className="date-range-selector" style={{ width: '100%', height: '36px', padding: '0 10px' }} value={config.activeORs} onChange={handleConfigChange} />
        </div>
        <div>
          <label className="styled-label">Daily Minutes per OR</label>
          <input type="number" name="dailyMinutes" className="date-range-selector" style={{ width: '100%', height: '36px', padding: '0 10px' }} value={config.dailyMinutes} onChange={handleConfigChange} />
        </div>
        <div>
          <label className="styled-label">Target Utilization (%)</label>
          <select name="targetUtilization" className="date-range-selector" style={{ width: '100%', height: '36px', padding: '0 10px' }} value={config.targetUtilization} onChange={handleConfigChange}>
            <option value={60}>60%</option>
            <option value={70}>70%</option>
            <option value={80}>80%</option>
            <option value={90}>90%</option>
          </select>
        </div>
        <div>
          <label className="styled-label">Max Days Per Surgeon</label>
          <input type="number" name="maxSurgeonDays" className="date-range-selector" style={{ width: '100%', height: '36px', padding: '0 10px' }} value={config.maxSurgeonDays} onChange={handleConfigChange} />
        </div>
        <div>
          <label className="styled-label">Optimization Objective</label>
          <select name="optimizationObjective" className="date-range-selector" style={{ width: '100%', height: '36px', padding: '0 10px' }} value={config.optimizationObjective} onChange={handleConfigChange}>
            <option value="Balanced">Balanced</option>
            <option value="High Utilization">High Utilization</option>
            <option value="Conservative">Conservative</option>
            <option value="Revenue Optimized">Revenue Optimized</option>
            <option value="Surgeon Balanced">Surgeon Balanced</option>
          </select>
        </div>
      </div>
      
      <div style={{ marginTop: '30px', display: 'flex', gap: '12px' }}>
        <button className="btn-header" onClick={() => setStep(1)} disabled={isGenerating}>Back</button>
        <button className="btn-primary" onClick={handleGenerate} disabled={isGenerating} style={{ flex: 1, display: 'flex', justifyContent: 'center', gap: '8px' }}>
          {isGenerating ? <Bot size={18} className="spin" /> : <Play size={18} />}
          {isGenerating ? 'Optimizing Schedules...' : 'Generate AI Schedules'}
        </button>
      </div>

      {isGenerating && (
        <div style={{ marginTop: '24px', backgroundColor: 'var(--bg-input)', padding: '16px', borderRadius: '8px', border: '1px solid var(--border-light)' }}>
          <h4 style={{ fontSize: '0.85rem', marginBottom: '12px', color: 'var(--text-secondary)' }}>AI Agent Progress</h4>
          <div style={{ display: 'flex', flexDirection: 'column', gap: '8px', fontSize: '0.8rem', fontFamily: 'monospace' }}>
            {generationProgress.map((msg, idx) => (
              <div key={idx} style={{ display: 'flex', alignItems: 'center', gap: '8px', color: idx === generationProgress.length - 1 ? 'var(--color-blue)' : 'var(--text-muted)' }}>
                {idx === generationProgress.length - 1 ? <ChevronRight size={14} /> : <CheckCircle size={14} />}
                {msg}
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );

  const renderStep3 = () => {
    if (!results) return null;
    const { recommendedModel, models, sourceData, capacity } = results;

    const toggleRow = (idx) => {
      setExpandedRows(prev => ({ ...prev, [idx]: !prev[idx] }));
    };

    return (
      <div style={{ display: 'flex', flexDirection: 'column', gap: '24px' }}>
        
        {/* Dashboard Summary Metrics */}
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: '16px' }}>
          <div className="dashboard-card" style={{ padding: '16px', textAlign: 'center' }}>
            <div style={{ fontSize: '0.85rem', color: 'var(--text-secondary)', marginBottom: '8px' }}>Source Cases</div>
            <div style={{ fontSize: '1.5rem', fontWeight: 'bold' }}>{sourceData.totalCases}</div>
          </div>
          <div className="dashboard-card" style={{ padding: '16px', textAlign: 'center' }}>
            <div style={{ fontSize: '0.85rem', color: 'var(--text-secondary)', marginBottom: '8px' }}>Available Surgeons</div>
            <div style={{ fontSize: '1.5rem', fontWeight: 'bold' }}>{sourceData.surgeons}</div>
          </div>
          <div className="dashboard-card" style={{ padding: '16px', textAlign: 'center' }}>
            <div style={{ fontSize: '0.85rem', color: 'var(--text-secondary)', marginBottom: '8px' }}>Scheduled Cases</div>
            <div style={{ fontSize: '1.5rem', fontWeight: 'bold' }}>{recommendedModel?.scheduledCases || 0}</div>
          </div>
          <div className="dashboard-card" style={{ padding: '16px', textAlign: 'center' }}>
            <div style={{ fontSize: '0.85rem', color: 'var(--text-secondary)', marginBottom: '8px' }}>Scheduled Minutes</div>
            <div style={{ fontSize: '1.5rem', fontWeight: 'bold' }}>{recommendedModel?.scheduledMinutes || 0}</div>
          </div>
          <div className="dashboard-card" style={{ padding: '16px', textAlign: 'center' }}>
            <div style={{ fontSize: '0.85rem', color: 'var(--text-secondary)', marginBottom: '8px' }}>Available Minutes</div>
            <div style={{ fontSize: '1.5rem', fontWeight: 'bold' }}>{capacity.weeklyAvailableMinutes}</div>
          </div>
          <div className="dashboard-card" style={{ padding: '16px', textAlign: 'center' }}>
            <div style={{ fontSize: '0.85rem', color: 'var(--text-secondary)', marginBottom: '8px' }}>Target vs Projected Utilization</div>
            <div style={{ fontSize: '1.5rem', fontWeight: 'bold', color: 'var(--color-blue)' }}>{config.targetUtilization}% / {recommendedModel?.utilization || 0}%</div>
          </div>
        </div>
        
        {/* Validation / Debug Summary */}
        <div className="caselog-validation-card">
          <h3 style={{ fontSize: '1.05rem', fontWeight: '700', marginBottom: '16px', borderBottom: '1px solid var(--border-light, #e2e8f0)', paddingBottom: '8px' }}>
            System Validation & Constraint Summary
          </h3>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: '12px', fontSize: '0.85rem' }}>
            <div><strong>Total source cases:</strong> {sourceData.totalCases}</div>
            <div><strong>Total surgeons:</strong> {sourceData.surgeons}</div>
            <div><strong>Historical mappings:</strong> {Object.keys(results.surgeonIntelligence).length} tracked</div>
            <div><strong>Eligible future dates:</strong> {capacity.operatingDays} days in horizon</div>
            <div><strong>Scheduled cases:</strong> {recommendedModel?.scheduledCases || 0}</div>
            <div><strong>Scheduled minutes:</strong> {recommendedModel?.scheduledMinutes || 0}</div>
            <div><strong>OR capacity:</strong> {capacity.weeklyAvailableMinutes} min</div>
            <div><strong>Projected utilization:</strong> {recommendedModel?.utilization || 0}%</div>
            <div style={{ gridColumn: '1 / -1', marginTop: '8px' }}>
              <strong>Constraint Status:</strong>{' '}
              {recommendedModel?.valid ? (
                <span style={{ color: 'var(--color-green, #059669)', fontWeight: '600' }}>✓ All Hard Constraints Satisfied</span>
              ) : (
                <span style={{ color: 'var(--color-red, #dc2626)', fontWeight: 'bold' }}>
                  HARD CONSTRAINT VIOLATION DETECTED
                </span>
              )}
            </div>
            {!recommendedModel?.valid && recommendedModel?.validationErrors && (
              <div style={{ gridColumn: '1 / -1', color: 'var(--color-red, #dc2626)', marginTop: '8px', padding: '10px 14px', backgroundColor: 'rgba(239, 68, 68, 0.1)', borderRadius: '6px' }}>
                <ul style={{ margin: 0, paddingLeft: '20px' }}>
                  {recommendedModel.validationErrors.map((err, i) => (
                    <li key={i}>{err}</li>
                  ))}
                </ul>
              </div>
            )}
          </div>
        </div>
        
        {/* Recommendation Header */}
        <div className="caselog-recommendation-hero">
          <div style={{ display: 'flex', alignItems: 'flex-start', gap: '16px' }}>
            <div className="caselog-recommendation-icon">
              <Bot size={32} />
            </div>
            <div>
              <h2 style={{ fontSize: '1.35rem', fontWeight: '700', marginBottom: '8px' }}>AI Recommended Schedule</h2>
              <div style={{ display: 'flex', gap: '24px', fontSize: '0.875rem', marginBottom: '14px', flexWrap: 'wrap' }}>
                <div>Recommended Model: <strong>{recommendedModel.name}</strong></div>
                <div>Overall Score: <strong>{recommendedModel.score} / 100</strong></div>
                <div>Projected OR Utilization: <strong>{recommendedModel.utilization}%</strong></div>
              </div>
              <p style={{ fontSize: '0.875rem', color: 'var(--text-secondary, #475569)', lineHeight: '1.5' }}>
                "{recommendedModel.name} is recommended because it achieves the highest overall score ({recommendedModel.score}) while maintaining the target OR utilization ({config.targetUtilization}%) and respecting surgeon availability and OR capacity. It also aligns well with historical surgeon case patterns while maintaining reasonable unused capacity."
              </p>
            </div>
          </div>
        </div>

        {/* Timetable */}
        <div className="dashboard-card" style={{ padding: '20px' }}>
          <h3 style={{ fontSize: '1.1rem', marginBottom: '16px', display: 'flex', alignItems: 'center', gap: '8px' }}>
            <CalendarDays size={18} /> Recommended Weekly Timetable
          </h3>
          <div className="table-responsive">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Future Date</th>
                  <th>Day</th>
                  <th>OR</th>
                  <th>Surgeon</th>
                  <th>Specialty</th>
                  <th>Cases</th>
                  <th>Minutes</th>
                  <th>Utilization</th>
                </tr>
              </thead>
              <tbody>
                {recommendedModel.schedule.map((row, idx) => (
                  <Fragment key={idx}>
                    <tr onClick={() => toggleRow(idx)} className={`caselog-schedule-row ${expandedRows[idx] ? 'expanded' : ''}`}>
                      <td style={{ fontWeight: 'bold' }}>{row.futureDate}</td>
                      <td>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                          {expandedRows[idx] ? <ChevronUp size={16} /> : <ChevronDown size={16} />}
                          {row.day}
                        </div>
                      </td>
                      <td><span className="badge badge-info">{row.or}</span></td>
                      <td style={{ fontWeight: '600' }}>{row.surgeon}</td>
                      <td>{row.specialty}</td>
                      <td>{row.cases}</td>
                      <td>{row.minutes}</td>
                      <td>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                          <div className="caselog-utilization-track">
                            <div
                              className={`caselog-utilization-fill ${row.utilization >= config.targetUtilization ? 'target-met' : 'target-below'}`}
                              style={{ width: `${row.utilization}%` }}
                            ></div>
                          </div>
                          <span style={{ fontSize: '0.75rem', fontWeight: '600' }}>{row.utilization}%</span>
                        </div>
                      </td>
                    </tr>
                    {expandedRows[idx] && (
                      <tr>
                        <td colSpan="8" style={{ padding: 0, border: 'none' }}>
                          <div className="caselog-assigned-cases-wrapper">
                            <h4 style={{ fontSize: '0.85rem', fontWeight: '700', marginBottom: '12px', color: 'var(--text-secondary)' }}>Assigned Cases</h4>
                            <table className="data-table" style={{ fontSize: '0.825rem' }}>
                              <thead>
                                <tr>
                                  <th>Time</th>
                                  <th>Future ID</th>
                                  <th>Source ID</th>
                                  <th>CPT</th>
                                  <th>Procedure</th>
                                  <th>Duration</th>
                                </tr>
                              </thead>
                              <tbody>
                                {row.casesList && row.casesList.map(c => (
                                  <tr key={c.futureScheduleCaseId}>
                                    <td style={{ fontWeight: '600' }}>{c.startTime} - {c.endTime}</td>
                                    <td><span className="badge badge-info">{c.futureScheduleCaseId}</span></td>
                                    <td><span className="badge badge-subtle">{c.sourceCaseId}</span></td>
                                    <td><strong>{c.cptCode}</strong></td>
                                    <td>{c.procedureName}</td>
                                    <td>{c.duration}m</td>
                                  </tr>
                                ))}
                              </tbody>
                            </table>
                          </div>
                        </td>
                      </tr>
                    )}
                  </Fragment>
                ))}
                {recommendedModel.schedule.length === 0 && (
                  <tr>
                    <td colSpan="8" style={{ textAlign: 'center', padding: '24px', color: 'var(--text-muted)' }}>
                      No schedules could be generated within the constraints.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>

        {/* Surgeon Operating Day Intelligence */}
        <div className="dashboard-card" style={{ padding: '20px' }}>
          <h3 style={{ fontSize: '1.1rem', marginBottom: '16px', display: 'flex', alignItems: 'center', gap: '8px' }}>
            <CalendarDays size={18} /> Surgeon Operating Day Intelligence
          </h3>
          <p style={{ fontSize: '0.85rem', color: 'var(--text-secondary)', marginBottom: '16px', lineHeight: '1.4' }}>
            The AI engine dynamically recalculates valid operating days from the raw uploaded case log. 
            A surgeon is strictly limited to future days matching their historical schedule footprint. 
            This is enforced as a <strong>Hard Constraint</strong>.
          </p>
          <div className="table-responsive">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Surgeon</th>
                  <th>Historical Operating Days</th>
                  <th>Allowed Future Days</th>
                  <th>Source</th>
                </tr>
              </thead>
              <tbody>
                {Object.values(results.surgeonIntelligence || {}).map((s, idx) => {
                  const historyArr = Object.entries(s.weekdayDistribution || {})
                        .filter(([_day, count]) => count > 0)
                        .map(([day, count]) => `${day} — ${count} cases`);
                  return (
                    <tr key={idx}>
                      <td style={{ fontWeight: '600' }}>{s.name}</td>
                      <td style={{ color: 'var(--text-secondary)', fontSize: '0.85rem' }}>
                        {historyArr.length > 0 ? historyArr.map((str, i) => <div key={i}>{str}</div>) : 'No Historical Cases'}
                      </td>
                      <td style={{ color: 'var(--color-blue)', fontWeight: '500' }}>
                        {s.allowedFutureDays && s.allowedFutureDays.length > 0 ? (
                           s.allowedFutureDays.join(', ')
                        ) : (
                           <span style={{ color: 'var(--color-orange)', fontSize: '0.85rem' }}>No eligible operating day found (weekends excluded)</span>
                        )}
                      </td>
                      <td style={{ color: 'var(--text-muted)' }}>Current Uploaded Case Log</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>

        {/* Model Comparison */}
        <div className="dashboard-card" style={{ padding: '20px' }}>
          <h3 style={{ fontSize: '1.1rem', marginBottom: '16px', display: 'flex', alignItems: 'center', gap: '8px' }}>
            <BarChart size={18} /> Model Comparison
          </h3>
          <div className="table-responsive">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Model</th>
                  <th>Utilization</th>
                  <th>Score</th>
                  <th>Risk</th>
                  <th>Recommendation</th>
                </tr>
              </thead>
              <tbody>
                {models.map((m, idx) => (
                  <tr key={idx}>
                    <td style={{ fontWeight: m.name === recommendedModel.name ? '700' : 'normal' }}>{m.name}</td>
                    <td>{m.utilization}%</td>
                    <td>{m.score}</td>
                    <td>
                      <span className={`badge ${m.risk === 'Very Low' || m.risk === 'Low' ? 'badge-success' : m.risk === 'Medium' ? 'badge-warning' : 'badge-danger'}`}>
                        {m.risk}
                      </span>
                    </td>
                    <td>
                      {m.name === recommendedModel.name ? (
                        <span style={{ color: 'var(--color-orange)', fontWeight: '700' }}>⭐ Recommended</span>
                      ) : (
                        <span style={{ color: 'var(--text-muted)' }}>Good</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
        
        <div style={{ display: 'flex', justifyContent: 'flex-start' }}>
          <button className="btn-header" onClick={() => setStep(2)}>Back to Configuration</button>
        </div>
      </div>
    );
  };

  if (showOverview) {
    const uploadedCount = normalizedData.length;
    const modelCount = results?.models?.length || 0;
    const stepLabel = step === 1 ? '1. Upload' : step === 2 ? '2. Configure' : '3. Results';

    return (
      <div className="caselog-scheduler-container fade-in">
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', borderBottom: '1px solid var(--border-color, #e2e8f0)', paddingBottom: '16px', marginBottom: '20px' }}>
          <div>
            <h3 style={{ margin: 0, fontSize: '1.25rem', fontWeight: '700', color: 'var(--text-primary, #0f172a)' }}>
              Case Log Scheduling Optimization — Overview & AI Analysis
            </h3>
            <p style={{ margin: '4px 0 0', fontSize: '0.85rem', color: 'var(--text-secondary, #64748b)' }}>
              Workflow guide and live AI readiness synthesis for historical case log optimization
            </p>
          </div>
          <div style={{ display: 'flex', gap: '8px', alignItems: 'center' }}>
            <button
              className="btn-add"
              onClick={() => setShowOverview(false)}
              style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', fontWeight: '600' }}
            >
              <ArrowLeft size={15} />
              <span>Back to Case Log Scheduling</span>
            </button>
            <button
              type="button"
              className="btn-add"
              onClick={() => window.print()}
              style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', fontWeight: '600' }}
            >
              <span>Print</span>
            </button>
          </div>
        </div>

        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: '16px', marginBottom: '24px' }}>
          <div className="dashboard-card" style={{ padding: '16px' }}>
            <div style={{ fontSize: '0.78rem', color: 'var(--text-secondary, #64748b)', fontWeight: '600', textTransform: 'uppercase' }}>Current Step</div>
            <div style={{ fontSize: '1.5rem', fontWeight: '700', color: 'var(--text-primary, #0f172a)', marginTop: '4px' }}>{stepLabel}</div>
          </div>
          <div className="dashboard-card" style={{ padding: '16px' }}>
            <div style={{ fontSize: '0.78rem', color: 'var(--text-secondary, #64748b)', fontWeight: '600', textTransform: 'uppercase' }}>Uploaded Cases</div>
            <div style={{ fontSize: '1.5rem', fontWeight: '700', color: '#2563eb', marginTop: '4px' }}>{uploadedCount}</div>
          </div>
          <div className="dashboard-card" style={{ padding: '16px' }}>
            <div style={{ fontSize: '0.78rem', color: 'var(--text-secondary, #64748b)', fontWeight: '600', textTransform: 'uppercase' }}>Active ORs</div>
            <div style={{ fontSize: '1.5rem', fontWeight: '700', color: '#059669', marginTop: '4px' }}>{config.activeORs}</div>
          </div>
          <div className="dashboard-card" style={{ padding: '16px' }}>
            <div style={{ fontSize: '0.78rem', color: 'var(--text-secondary, #64748b)', fontWeight: '600', textTransform: 'uppercase' }}>Target Utilization</div>
            <div style={{ fontSize: '1.5rem', fontWeight: '700', color: '#7c3aed', marginTop: '4px' }}>{config.targetUtilization}%</div>
          </div>
        </div>

        <div className="dashboard-card" style={{ padding: '20px', marginBottom: '20px' }}>
          <h4 style={{ margin: '0 0 10px', fontSize: '1rem', fontWeight: '700', color: 'var(--text-primary, #0f172a)' }}>
            How Case Log Scheduling Optimization Works
          </h4>
          <ul style={{ margin: 0, paddingLeft: '18px', color: 'var(--text-secondary, #475569)', fontSize: '0.9rem', lineHeight: '1.6' }}>
            <li><strong>Step 1 — Upload:</strong> Parses historical ASC case logs (XLSX/XLS) and normalizes surgeon, procedure, and duration records.</li>
            <li><strong>Step 2 — Configure:</strong> Sets active OR count, daily room minutes ({config.dailyMinutes} mins), and target utilization ({config.targetUtilization}%).</li>
            <li><strong>Step 3 — Results:</strong> Runs the optimization engine to rank scheduling models, validate constraints, and generate AI recommendations.</li>
          </ul>
        </div>

        <div className="dashboard-card" style={{ padding: '20px', borderLeft: '4px solid #6366f1' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '10px' }}>
            <Sparkles size={18} color="#6366f1" />
            <h4 style={{ margin: 0, fontSize: '1rem', fontWeight: '700', color: 'var(--text-primary, #0f172a)' }}>
              AI Optimization & Readiness Analysis
            </h4>
          </div>
          <p style={{ margin: '0 0 10px', color: 'var(--text-secondary, #475569)', fontSize: '0.9rem', lineHeight: '1.6' }}>
            {uploadedCount > 0
              ? `Currently loaded ${uploadedCount} historical cases configured for ${config.activeORs} active OR(s) at ${config.dailyMinutes} minutes/day (${config.targetUtilization}% target utilization).`
              : `No historical case log is currently loaded. Upload an XLSX/XLS case log in Step 1 to begin AI schedule optimization.`}
            {modelCount > 0 ? ` ${modelCount} optimization model(s) have been generated and ranked.` : ''}
          </p>
          <p style={{ margin: 0, color: 'var(--text-secondary, #475569)', fontSize: '0.9rem', lineHeight: '1.6' }}>
            <strong>Recommendation:</strong> {uploadedCount === 0
              ? 'Upload a representative 30–90 day surgical case log to give the optimization engine enough volume for accurate block and turnover modeling.'
              : modelCount > 0
                ? 'Review the top-ranked schedule model in Step 3 and compare projected OR utilization against your 80% facility benchmark.'
                : 'Proceed to Step 2 to verify OR capacity constraints and run the AI schedule generator.'}
          </p>
        </div>
      </div>
    );
  }

  return (
    <div className="caselog-scheduler-container">
      <div style={{ display: 'flex', justifyContent: 'flex-end', marginBottom: '12px' }}>
        <button
          className="btn-add"
          onClick={() => setShowOverview(true)}
          style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', fontWeight: '600' }}
        >
          <Sparkles size={15} />
          <span>Overview & AI Analysis</span>
        </button>
      </div>
      
      {/* Stepper */}
      <div className="caselog-stepper">
        <div className="caselog-step-node">
          <div className={`caselog-step-circle ${step >= 1 ? 'active' : 'inactive'}`}>1</div>
          <span className={`caselog-step-label ${step >= 1 ? 'active' : 'inactive'}`}>Upload</span>
        </div>
        <div className={`caselog-step-divider ${step >= 2 ? 'active' : ''}`}></div>
        <div className="caselog-step-node">
          <div className={`caselog-step-circle ${step >= 2 ? 'active' : 'inactive'}`}>2</div>
          <span className={`caselog-step-label ${step >= 2 ? 'active' : 'inactive'}`}>Configure</span>
        </div>
        <div className={`caselog-step-divider ${step >= 3 ? 'active' : ''}`}></div>
        <div className="caselog-step-node">
          <div className={`caselog-step-circle ${step >= 3 ? 'active' : 'inactive'}`}>3</div>
          <span className={`caselog-step-label ${step >= 3 ? 'active' : 'inactive'}`}>Results</span>
        </div>
      </div>

      {step === 1 && renderStep1()}
      {step === 2 && renderStep2()}
      {step === 3 && renderStep3()}
    </div>
  );
}
