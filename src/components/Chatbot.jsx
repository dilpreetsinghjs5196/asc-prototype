import React, { useState, useEffect, useRef, useCallback } from 'react';
import { Sparkles, X, Send, Mic, MicOff, Lock, Volume2, VolumeX, MessageSquare, Radio, Play, Square } from 'lucide-react';
import { db } from '../lib/supabase';
import { sendMessageToGemini } from '../lib/gemini';
import { deidentifyTextForAI } from '../utils/phiMasking.js';
import {
  buildLiveManagementPnlAndCash,
  buildLivePayerMetrics,
  buildLiveCptIntelligence,
  buildLiveOrAndBlockUtilization,
  getCaseCptCodes,
  resolveSurgeonName,
  resolveCasePayerName
} from '../services/liveCaseLogAnalyticsService.js';
import './Chatbot.css';

const SUPPORTED_LANGUAGES = [
  { code: 'pa-IN', name: 'Punjabi (ਪੰਜਾਬੀ / Panjabi)' },
  { code: 'hi-IN', name: 'Hindi / Hinglish (हिंदी)' },
  { code: 'en-IN', name: 'English (India/Global)' },
  { code: 'es-ES', name: 'Spanish (Español)' },
  { code: 'fr-FR', name: 'French (Français)' },
  { code: 'de-DE', name: 'German (Deutsch)' }
];

const Chatbot = () => {
  const [isOpen, setIsOpen] = useState(false);
  const [activeTab, setActiveTab] = useState('text'); // 'text' | 'live'
  const [selectedLang, setSelectedLang] = useState(() => localStorage.getItem('asc_ai_lang') || 'en-IN');
  const [messages, setMessages] = useState([
    {
      id: 1,
      type: 'bot',
      text: 'Hello! I am your Multilingual ASC Operations Assistant. You can speak or write to me in Punjabi, Hindi, English, or any selected language. I provide real-time guidance on operating room schedules, CPT surgical billing codes, procedure durations, and operational center metrics under strict HIPAA zero-PHI privacy safeguards. How can I assist you today?',
      time: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
    }
  ]);
  const [input, setInput] = useState('');
  const [isLoading, setIsLoading] = useState(false);

  // Database context state
  const [surgeons, setSurgeons] = useState([]);
  const [patients, setPatients] = useState([]);
  const [cptCodes, setCptCodes] = useState([]);
  const [surgeries, setSurgeries] = useState([]);
  const [orBlockSchedule, setOrBlockSchedule] = useState([]);
  const [otExtraCosts, setOtExtraCosts] = useState([]);
  const [payers, setPayers] = useState([]);
  const [operatingRooms, setOperatingRooms] = useState([]);
  const [staff, setStaff] = useState([]);
  const [claims, setClaims] = useState([]);

  // Live Voice Mode state (Reliable HTTP-based Continuous Voice Loop)
  const [liveStatus, setLiveStatus] = useState('Disconnected');
  const [isAiSpeaking, setIsAiSpeaking] = useState(false);
  const [liveTranscript, setLiveTranscript] = useState('');
  const [isLiveMuted, setIsLiveMuted] = useState(false);

  const messagesEndRef = useRef(null);
  const recognitionRef = useRef(null);
  const liveRecognitionRef = useRef(null);
  const liveLoopActiveRef = useRef(false);
  const [isListening, setIsListening] = useState(false);
  const [isSoundOn, setIsSoundOn] = useState(true);

  const refreshDatabaseContext = useCallback(async () => {
    const activeFacility = db.getActiveFacility?.() || null;
    const facId = activeFacility?.id || null;

    const safeGetClaims = () => {
      if (typeof db.getClaims !== 'function') return Promise.resolve([]);
      return Promise.resolve(db.getClaims(facId)).catch((err) => {
        if (err?.code === '42P01' || String(err?.message || '').includes('42P01')) {
          return [];
        }
        return [];
      });
    };

    try {
      const [
        data,
        surgs,
        pats,
        cpts,
        surgies,
        orBlocks,
        extraCosts,
        payersList,
        roomsList,
        staffList,
        claimsList
      ] = await Promise.all([
        db.getSettings(facId).catch(() => null),
        db.getSurgeons(facId).catch(() => []),
        db.getPatients(facId).catch(() => []),
        db.getCPTCodes(facId).catch(() => []),
        db.getSurgeries(facId).catch(() => []),
        db.getORBlockSchedule(facId).catch(() => []),
        db.getOTExtraCosts(facId).catch(() => []),
        db.getPayers(facId).catch(() => []),
        db.getOperatingRooms(facId).catch(() => []),
        db.getStaff(facId).catch(() => []),
        safeGetClaims()
      ]);

      setSurgeons(surgs);
      setPatients(pats);
      setCptCodes(cpts);
      setSurgeries(surgies);
      setOrBlockSchedule(orBlocks);
      setOtExtraCosts(extraCosts);
      setPayers(payersList);
      setOperatingRooms(roomsList);
      setStaff(staffList);
      setClaims(claimsList);

      return {
        surgs,
        pats,
        cpts,
        surgies,
        orBlocks,
        extraCosts,
        payersList,
        roomsList,
        staffList,
        claimsList,
        activeFacility,
        settingsData: data
      };
    } catch (err) {
      console.error('Failed to load real-time data for Chatbot:', err);
      return {
        surgs: [],
        pats: [],
        cpts: [],
        surgies: [],
        orBlocks: [],
        extraCosts: [],
        payersList: [],
        roomsList: [],
        staffList: [],
        claimsList: [],
        activeFacility,
        settingsData: null
      };
    }
  }, []);

  useEffect(() => {
    if (isOpen) {
      const timer = setTimeout(() => {
        refreshDatabaseContext();
      }, 0);
      return () => clearTimeout(timer);
    }
  }, [isOpen, refreshDatabaseContext]);

  // Preload TTS voices & Clean up on unmounting
  useEffect(() => {
    if ('speechSynthesis' in window) {
      window.speechSynthesis.getVoices();
      if (window.speechSynthesis.onvoiceschanged !== undefined) {
        window.speechSynthesis.onvoiceschanged = () => {
          window.speechSynthesis.getVoices();
        };
      }
    }

    return () => {
      liveLoopActiveRef.current = false;
      if (liveRecognitionRef.current) {
        try {
          liveRecognitionRef.current.stop();
        } catch (err) {
          console.debug('Recognition stop notice:', err);
        }
      }
      if (window.speechSynthesis) {
        window.speechSynthesis.cancel();
      }
    };
  }, []);

  // Robust Text-to-Speech Engine with Smart Fallbacks for Regional Languages (Punjabi / Hindi / Hinglish)
  const speakMessage = (text, targetLang, onEnd) => {
    if (!('speechSynthesis' in window) || !isSoundOn) {
      if (onEnd) setTimeout(onEnd, 3000);
      return;
    }
    
    window.speechSynthesis.cancel(); // Reset audio queue
    
    const cleanText = text.replace(/[*_#~]/g, '').trim();
    const utterance = new SpeechSynthesisUtterance(cleanText);
    const voices = window.speechSynthesis.getVoices();
    const langPrefix = targetLang.split('-')[0].toLowerCase();

    // 1. Check for exact language or language prefix voice (e.g. Punjabi pa-IN)
    let selectedVoice = voices.find(v => v.lang.toLowerCase().includes(targetLang.toLowerCase())) ||
                        voices.find(v => v.lang.toLowerCase().startsWith(langPrefix));

    // 2. SMART INDIAN DIALECT FALLBACK: On many Windows PCs, Punjabi ('pa-IN') voices are not installed. Fallback to Hindi ('hi-IN') or Indian English ('en-IN') so it reads Romanized Punjabi & Hinglish fluently!
    if (!selectedVoice && (targetLang === 'pa-IN' || targetLang === 'hi-IN' || targetLang === 'en-IN')) {
      selectedVoice = voices.find(v => v.lang.toLowerCase().includes('hi-in')) ||
                      voices.find(v => v.lang.toLowerCase().includes('en-in')) ||
                      voices.find(v => v.lang.toLowerCase().includes('hi')) ||
                      voices.find(v => v.lang.toLowerCase().includes('en'));
    }

    // 3. Global fallback so it NEVER stays silent
    if (!selectedVoice && voices.length > 0) {
      selectedVoice = voices.find(v => v.default) || voices[0];
    }

    if (selectedVoice) {
      utterance.voice = selectedVoice;
      // CRITICAL: Must sync utterance.lang with voice.lang, otherwise Chrome silences audio!
      utterance.lang = selectedVoice.lang;
    } else {
      utterance.lang = targetLang;
    }

    utterance.rate = 1.0;
    utterance.pitch = 1.0;

    if (onEnd) {
      utterance.onend = () => onEnd();
      utterance.onerror = (e) => {
        console.warn("Speech synthesis notice:", e);
        onEnd();
      };
    }

    // Workaround for Chrome garbage collector bug interrupting audio playback
    window.currentUtterance = utterance;

    try {
      window.speechSynthesis.speak(utterance);
    } catch (err) {
      console.error("Speech playback error:", err);
      if (onEnd) onEnd();
    }
  };

  // Initialize Speech Recognition for Text Chat input
  useEffect(() => {
    if ('webkitSpeechRecognition' in window || 'SpeechRecognition' in window) {
      const SpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition;
      recognitionRef.current = new SpeechRecognition();
      recognitionRef.current.continuous = false;
      recognitionRef.current.interimResults = false;

      recognitionRef.current.onresult = (event) => {
        let finalTranscript = '';
        for (let i = event.resultIndex; i < event.results.length; ++i) {
          if (event.results[i].isFinal) {
            finalTranscript += event.results[i][0].transcript;
          }
        }
        if (!finalTranscript && event.results.length > 0) {
           finalTranscript = event.results[event.results.length - 1][0].transcript;
        }

        if (finalTranscript) {
          setInput(finalTranscript);
        }
        setIsListening(false);
      };

      recognitionRef.current.onerror = (event) => {
        console.error('Speech recognition error in Text Chat', event.error);
        setIsListening(false);
      };

      recognitionRef.current.onend = () => {
        setIsListening(false);
      };
    }
  }, []);

  const toggleVoiceInput = () => {
    if (!recognitionRef.current) {
      alert("Voice recognition is not supported in this browser.");
      return;
    }

    if (isListening) {
      recognitionRef.current.stop();
      setIsListening(false);
    } else {
      recognitionRef.current.lang = selectedLang;
      recognitionRef.current.start();
      setIsListening(true);
    }
  };

  const scrollToBottom = () => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  };

  useEffect(() => {
    if (activeTab === 'text') {
      scrollToBottom();
    }
  }, [messages, isOpen, activeTab]);

  const handleLanguageChange = (e) => {
    const newLang = e.target.value;
    setSelectedLang(newLang);
    localStorage.setItem('asc_ai_lang', newLang);
    if (liveStatus !== 'Disconnected') {
      stopLiveVoice();
    }
  };

  const prepareContextData = (userPrompt = '', customData = null) => {
    const sList = customData?.surgs || surgeons;
    const pList = customData?.pats || patients;
    const cList = customData?.cpts || cptCodes;
    const surgList = customData?.surgies || surgeries;
    const blockList = customData?.orBlocks || orBlockSchedule;
    const extraList = customData?.extraCosts || otExtraCosts;
    const payersList = customData?.payersList || payers;
    const roomsList = customData?.roomsList || operatingRooms;
    const staffList = customData?.staffList || staff;
    const claimsList = customData?.claimsList || claims;
    const activeFacility = customData?.activeFacility || db.getActiveFacility?.() || null;
    const settingsData = customData?.settingsData || null;

    const MAX_CONTEXT_CHARS = 48000;
    const MAX_SURGERY_ROWS = 80;
    const fmtUsd = (val) => `$${Number(val || 0).toFixed(2)}`;

    const getSurgeonName = (s) => {
      if (!s) return 'Unknown';
      if (s.name && s.name !== 'undefined') return s.name;
      const full = `${s.firstname || ''} ${s.lastname || ''}`.trim();
      if (full) return `Dr. ${full.replace(/^Dr\.?\s*/i, '')}`;
      return s.doctor_name || s.surgeon_name || `Surgeon #${s.id || 'N/A'}`;
    };

    const getSurgeryCost = (s) => {
      const componentSum =
        Number(s.supplies_cost || 0) +
        Number(s.implants_cost || 0) +
        Number(s.medications_cost || 0) +
        Number(s.tray_cost || 0) +
        Number(s.actual_labor_cost || 0) +
        Number(s.actual_room_cost || 0);
      return componentSum > 0 ? componentSum : Number(s.cost || 0);
    };

    const getSurgeryReimbursement = (s) =>
      Number(s.expected_reimbursement ?? s.reimbursement ?? s.billed_amount ?? s.revenue ?? 0);

    const promptLower = String(userPrompt || '').toLowerCase();
    const stopWords = new Set([
      'the', 'and', 'for', 'are', 'with', 'from', 'this', 'that', 'what', 'when',
      'where', 'which', 'who', 'how', 'can', 'you', 'show', 'tell', 'give', 'list',
      'all', 'any', 'have', 'has', 'was', 'were', 'did', 'does', 'our', 'about'
    ]);
    const queryTokens = promptLower
      .split(/[^a-z0-9-]+/)
      .map((tok) => tok.trim())
      .filter((tok) => tok.length >= 2 && !stopWords.has(tok));

    const selectedLangObj = SUPPORTED_LANGUAGES.find(l => l.code === selectedLang) || SUPPORTED_LANGUAGES[0];
    const contextParts = [];

    const facilityLabel = activeFacility?.name || settingsData?.hospital_name || settingsData?.facility_name || 'Active Surgery Center';
    const facilityIdLabel = activeFacility?.id || 'Unassigned';

    // System Header with Strict Multilingual Guidance & Pronounceable Script Rules
    contextParts.push(
      `=== ASC MANAGER REAL-TIME DATABASE CONTEXT ===\n` +
      `Active Facility: ${facilityLabel} (ID: ${facilityIdLabel})\n` +
      `Current Date & Time: ${new Date().toLocaleString()}\n` +
      `You have real-time access to structured facility rollups and de-identified case records below.\n\n` +
      `CRITICAL MULTILINGUAL INSTRUCTION FOR SPEECH & TEXT:\n` +
      `1. The user's interface is set to: "${selectedLangObj.name}" (${selectedLang}).\n` +
      `2. Detect the exact language/dialect of the user's input (Punjabi, Hindi, Hinglish, English, etc.) and answer directly in THAT EXACT SAME LANGUAGE!\n` +
      `3. SPEECH PRONUNCIATION REQUIREMENT: When replying in Punjabi or Hindi, ALWAYS provide clear conversational Romanized script (e.g. Romanized Punjabi / Pinglish like 'Hanjii, ajh diyan 5 surgeries scheduled ne...' or Hinglish / simple style) so standard voice audio synthesizers can speak your answer aloud naturally without failing on unreadable characters!\n` +
      `4. Provide exact answers using only the verified ASC operational database below. Keep answers conversational, natural, and highly professional.`
    );

    // Facility Resources: Operating Rooms, Staff Role Summary, Payer Directory
    if (roomsList && roomsList.length > 0) {
      const roomsText = roomsList.slice(0, 30).map((room, idx) => {
        const roomLabel = room.room_name || room.name || `OR ${room.room_number || idx + 1}`;
        const spec = room.specialty || room.room_type || 'Multi-Specialty';
        const status = room.is_active === false ? 'Inactive' : 'Active';
        return `- ${roomLabel} | Specialty: ${spec} | Status: ${status}`;
      }).join('\n');
      contextParts.push(`--- OPERATING ROOMS (${roomsList.length} Configured) ---\n${roomsText}`);
    }

    if (staffList && staffList.length > 0) {
      const roleCounts = new Map();
      let activeCount = 0;
      staffList.forEach((member) => {
        if (member.is_active !== false && String(member.status || 'Active').toLowerCase() !== 'inactive') {
          activeCount += 1;
        }
        const roleKey = member.role || member.credentials || 'Clinical Staff';
        roleCounts.set(roleKey, (roleCounts.get(roleKey) || 0) + 1);
      });
      const roleBreakdown = Array.from(roleCounts.entries())
        .map(([roleName, count]) => `${roleName}: ${count}`)
        .join(' | ');
      contextParts.push(
        `--- CLINICAL STAFF SUMMARY (Total: ${staffList.length} | Active: ${activeCount}) ---\n` +
        `Role/Credential Mix: ${roleBreakdown}`
      );
    }

    if (payersList && payersList.length > 0) {
      const payerDir = payersList.slice(0, 30).map((payer) => {
        const payerName = payer.trade_name || payer.name || payer.legal_name || 'Unknown Payer';
        const code = payer.payer_code ? ` (${payer.payer_code})` : '';
        const cat = payer.payer_category || payer.payer_type || 'Commercial';
        return `- ${payerName}${code} [${cat}]`;
      }).join('\n');
      contextParts.push(`--- PAYER MASTER DIRECTORY (${payersList.length} Active Payers) ---\n${payerDir}`);
    }

    // Structured Facility-Level Rollups (via liveCaseLogAnalyticsService)
    if (surgList && surgList.length > 0) {
      try {
        let totalCostAll = 0;
        let totalExpectedReimbAll = 0;
        let totalInsPaidAll = 0;
        let totalInsPendingAll = 0;
        let totalPatPaidAll = 0;
        let totalPrepayAll = 0;
        let totalPatBalanceAll = 0;
        const statusCounts = new Map();

        surgList.forEach((s) => {
          const st = String(s.status || 'Scheduled').trim();
          statusCounts.set(st, (statusCounts.get(st) || 0) + 1);
          totalCostAll += getSurgeryCost(s);
          totalExpectedReimbAll += getSurgeryReimbursement(s);
          totalInsPaidAll += Number(s.insurance_paid || 0);
          totalInsPendingAll += Number(s.insurance_pending || 0);
          const patPrepay = Math.max(0, Number(s.patient_prepayment || 0));
          totalPrepayAll += patPrepay;
          totalPatPaidAll += Math.max(patPrepay, Number(s.patient_paid || 0));
          totalPatBalanceAll += Number(s.patient_balance || 0);
        });

        const statusSummary = Array.from(statusCounts.entries())
          .map(([st, cnt]) => `${st}: ${cnt}`)
          .join(' | ');

        const pnlBundle = buildLiveManagementPnlAndCash(surgList, sList, roomsList, {}, activeFacility);
        const orUtil = buildLiveOrAndBlockUtilization({
          surgeries: surgList,
          operatingRooms: roomsList,
          orBlockSchedule: blockList,
          surgeonsList: sList
        });
        const payerMetrics = buildLivePayerMetrics(surgList, payersList);
        const cptIntel = buildLiveCptIntelligence(surgList, cList, sList, payersList);

        const cap = orUtil?.facilityCapacitySummary || {};
        const monthlyText = (pnlBundle?.pnlPeriods || []).slice(0, 12).map((period) =>
          `${period.monthKey}: Cases=${period.casesCount} (Clean=${period.cleanCount}) | OR_Mins=${period.orMinutes} | Gross=${fmtUsd(period.grossPatientRevenue)} | NetRev=${fmtUsd(period.netPatientRevenue)} | DirectCost=${fmtUsd(period.totalDirectCosts)} | Margin=${fmtUsd(period.directClinicalMargin)} (${period.clinicalMarginPct}%)`
        ).join('\n');

        const payerRollupText = (payerMetrics || []).slice(0, 15).map((pm) =>
          `${pm.payerName} [${pm.payerCategory}]: Cases=${pm.claimsCount} | Billed=${fmtUsd(pm.totalBilledAmount)} | NetColl=${fmtUsd(pm.totalNetCollections)} | Realization=${pm.realizationRatePct}% | Denials=${pm.firstPassDenialCount} (${pm.firstPassDenialRatePct}%) | AR_Bal=${fmtUsd(pm.totalArBalance)} | Grade=${pm.performanceGrade}`
        ).join('\n');

        const cptRollupText = (cptIntel || []).slice(0, 25).map((ci) =>
          `CPT ${ci.cptCode} (${ci.procedureName}): Vol=${ci.annualCaseVolume} | AvgOR=${ci.avgActualOrMinutes}m | NetColl=${fmtUsd(ci.netCollections)} | DirectCost=${fmtUsd(ci.totalDirectCost)} | Margin=${fmtUsd(ci.contributionMargin)} | Margin/OR_Hr=${fmtUsd(ci.marginPerOrHour)}`
        ).join('\n');

        contextParts.push(
          `--- FACILITY LIVE ROLLUPS (${surgList.length} Total Cases) ---\n` +
          `Case Status Breakdown: ${statusSummary}\n` +
          `Aggregate Financials: Total Cost=${fmtUsd(totalCostAll)} | Expected Reimbursement=${fmtUsd(totalExpectedReimbAll)} | Insurance Paid=${fmtUsd(totalInsPaidAll)} | Insurance Pending=${fmtUsd(totalInsPendingAll)} | Patient Paid=${fmtUsd(totalPatPaidAll)} (Prepaid=${fmtUsd(totalPrepayAll)}) | Patient Balance=${fmtUsd(totalPatBalanceAll)}\n` +
          `OR Capacity Summary: Active Rooms=${cap.activeRoomsCount || 0}/${cap.configuredRoomsCount || 0} | In-Room Mins=${cap.totalInRoomMinutes || 0} | Turnover Mins=${cap.totalTurnoverMinutes || 0} | Unused Staffed Mins=${cap.totalUnusedOrMinutes || 0} | Block Surgeons=${cap.blockedSurgeonsCount || 0} | Open-Pool Surgeons=${cap.openPoolSurgeonsCount || 0} | Unused Block Mins=${cap.totalUnusedBlockMinutes || 0}` +
          (monthlyText ? `\n\nMonthly P&L & Volume Rollups (Recent ${Math.min(12, pnlBundle.pnlPeriods.length)} Months):\n${monthlyText}` : '') +
          (payerRollupText ? `\n\nPayer Performance Rollups (Top ${Math.min(15, payerMetrics.length)}):\n${payerRollupText}` : '') +
          (cptRollupText ? `\n\nTop CPT Economics Rollups (Top ${Math.min(25, cptIntel.length)}):\n${cptRollupText}` : '')
        );
      } catch (rollupErr) {
        console.warn('Chatbot rollup generation fallback:', rollupErr);
      }
    }

    // Claims Summary (De-Identified: strictly excludes claim.patients PHI)
    if (claimsList && claimsList.length > 0) {
      const claimStatusCounts = new Map();
      let claimsBilledTotal = 0;
      let claimsPaidTotal = 0;
      claimsList.forEach((cl) => {
        const st = cl.claim_status || cl.scrub_status || cl.status || 'UNKNOWN';
        claimStatusCounts.set(st, (claimStatusCounts.get(st) || 0) + 1);
        claimsBilledTotal += Number(cl.total_billed_amount ?? cl.billed_amount ?? 0);
        claimsPaidTotal += Number(cl.total_paid_amount ?? cl.paid_amount ?? 0);
      });
      const claimBreakdown = Array.from(claimStatusCounts.entries())
        .map(([st, cnt]) => `${st}: ${cnt}`)
        .join(' | ');
      const recentClaimsText = claimsList.slice(0, 15).map((cl, idx) => {
        const payerName = cl.payers?.name || cl.payer_name || 'Payer N/A';
        const dos = cl.surgeries?.date || cl.service_date || 'N/A';
        const proc = cl.surgeries?.procedure_name || 'Surgical Claim';
        const billed = fmtUsd(cl.total_billed_amount ?? cl.billed_amount ?? 0);
        const paid = fmtUsd(cl.total_paid_amount ?? cl.paid_amount ?? 0);
        return `[Claim #${cl.claim_number || cl.id || idx + 1}] DOS: ${dos} | Payer: ${payerName} | Proc: ${proc} | Status: ${cl.claim_status || cl.status || 'N/A'} | Scrub: ${cl.scrub_status || 'N/A'} | Billed: ${billed} | Paid: ${paid}`;
      }).join('\n');
      contextParts.push(
        `--- CLAIMS & SCRUBBER SUMMARY (Total: ${claimsList.length} Claims | Billed: ${fmtUsd(claimsBilledTotal)} | Paid: ${fmtUsd(claimsPaidTotal)}) ---\n` +
        `Status Mix: ${claimBreakdown}\n${recentClaimsText}`
      );
    }

    // Surgeons Database (Sanitized for AI Context)
    if (sList && sList.length > 0) {
      const surgeonText = sList.slice(0, 60).map((s, idx) => {
        const name = getSurgeonName(s);
        const spec = s.specialty || 'General Surgery';
        const status = s.status || 'Active';
        return `[Surgeon ID: ${s.id || idx + 1}] Name: ${name} | Specialty: ${spec} | Status: ${status}`;
      }).join('\n');
      contextParts.push(`--- SURGEON DIRECTORY (Total: ${sList.length} Credentialed Surgeons) ---\n${surgeonText}`);
    } else {
      contextParts.push(`--- SURGEON DIRECTORY ---\nNo surgeons currently listed in the database.`);
    }

    // Patients Database (HIPAA Minimum Necessary & De-Identification: 45 CFR § 164.514)
    // NOTE: Direct patient names, MRNs, DOBs, phone numbers, and addresses are strictly excluded from AI prompts.
    if (pList && pList.length > 0) {
      contextParts.push(`--- PATIENT REGISTRY SUMMARY (Total Registered Patients: ${pList.length}) ---
Privacy Safeguard (HIPAA § 164.514): Individual patient Protected Health Information (PHI) such as full names, MRNs, dates of birth, phone numbers, and home addresses are strictly stripped from external AI prompts. For specific individual patient charts, instruct the user to view the secure, authenticated Patient Registry screen.`);
    } else {
      contextParts.push(`--- PATIENT REGISTRY ---\nNo patient records registered in database.`);
    }

    // Surgeries / Case Log (De-Identified, Query-Matched & Bounded at MAX_SURGERY_ROWS)
    if (surgList && surgList.length > 0) {
      const enrichedSurgeries = surgList.map((s, idx) => {
        const resolvedSurgeon = resolveSurgeonName(s, sList);
        const surgeonName = resolvedSurgeon && resolvedSurgeon !== 'Unknown Surgeon'
          ? resolvedSurgeon
          : getSurgeonName(s.surgeons || s);
        const payerName = resolveCasePayerName(s, payersList);
        const date = s.date ? String(s.date).slice(0, 10) : 'Unscheduled';
        const time = s.start_time || s.time || 'TBD';
        const room = s.or_room || s.operating_rooms?.room_name || s.operating_room || s.room || 'Assigned OR';
        const cpts = getCaseCptCodes(s);
        const cptStr = cpts.length > 0
          ? cpts.join(', ')
          : (Array.isArray(s.cpt_codes) ? s.cpt_codes.join(', ') : (s.cpt_codes || s.cpt_code || s.cpt || 'N/A'));
        const proc = s.procedure_name || s.procedure || s.cpt_description || 'Surgical Procedure';
        const status = s.status || 'Scheduled';
        const cancelReason = s.cancellation_reason ? ` (Reason: ${s.cancellation_reason})` : '';
        const totalCost = getSurgeryCost(s);
        const expectedReimb = getSurgeryReimbursement(s);
        const claimStatus = s.claim_status || 'N/A';
        const paymentStatus = s.payment_status || 'N/A';
        const insPaid = Number(s.insurance_paid || 0);
        const insPending = s.insurance_pending !== undefined && s.insurance_pending !== null
          ? fmtUsd(s.insurance_pending)
          : 'N/A';
        const patBalance = Number(s.patient_balance || 0);

        const searchable = `${date} ${time} ${room} ${surgeonName} ${payerName} ${proc} ${cptStr} ${status} ${claimStatus} ${paymentStatus} ${s.cancellation_reason || ''}`.toLowerCase();
        const matchScore = queryTokens.reduce((acc, tok) => (searchable.includes(tok) ? acc + 1 : acc), 0);

        const line =
          `[Case ID: ${s.id || idx + 1}] Date: ${date} at ${time} | OR: ${room} | Surgeon: ${surgeonName} | Payer: ${payerName} | ` +
          `Patient: [De-Identified] | Procedure: ${proc} (CPT: ${cptStr}) | Status: ${status}${cancelReason} | ` +
          `Total Cost: ${fmtUsd(totalCost)} | Expected Reimbursement: ${fmtUsd(expectedReimb)} | ` +
          `Claim: ${claimStatus} | Pay: ${paymentStatus} | InsPaid: ${fmtUsd(insPaid)} | InsPending: ${insPending} | PatBal: ${fmtUsd(patBalance)}`;

        return { date, matchScore, line };
      });

      enrichedSurgeries.sort((a, b) => {
        if (b.matchScore !== a.matchScore) return b.matchScore - a.matchScore;
        return String(b.date).localeCompare(String(a.date));
      });

      const selectedSurgeries = enrichedSurgeries.slice(0, MAX_SURGERY_ROWS);
      const matchedCount = enrichedSurgeries.filter((item) => item.matchScore > 0).length;

      contextParts.push(
        `--- SURGICAL CASE LOG & BILLING DETAILS (Showing ${selectedSurgeries.length} of ${surgList.length} Total Surgeries; Query Matches: ${matchedCount}) ---\n` +
        selectedSurgeries.map((item) => item.line).join('\n')
      );
    } else {
      contextParts.push(`--- SURGICAL CASE LOG ---\nNo surgical cases logged yet.`);
    }

    // OR Block Schedule (Bounded)
    if (blockList && blockList.length > 0) {
      const displayBlocks = blockList.slice(0, 40);
      const blockText = displayBlocks.map((b, idx) => {
        const room = b.room_name || b.room || b.or || 'OR';
        const provider = b.provider_name || b.surgeon || getSurgeonName(b);
        const day = b.day_of_week || b.date || 'Weekly';
        const time = (b.start_time && b.end_time) ? `${b.start_time} - ${b.end_time}` : 'Full Day Block';
        return `[Block ID: ${b.id || idx + 1}] Room: ${room} | Provider: ${provider} | Schedule: ${day} (${time})`;
      }).join('\n');
      contextParts.push(`--- OR BLOCK SCHEDULES (Showing ${displayBlocks.length} of ${blockList.length} Blocks) ---\n${blockText}`);
    }

    // Token-Optimized CPT Codes & Supply Context (Query-Matched & Bounded)
    const isBillingOrProcedureQuery =
      promptLower.includes('cpt') || promptLower.includes('code') || promptLower.includes('cost') ||
      promptLower.includes('price') || promptLower.includes('reimbursement') || promptLower.includes('margin') ||
      promptLower.includes('procedure') || promptLower.includes('supply') || promptLower.includes('duration') ||
      promptLower.includes('turnover') || promptLower.includes('charge') || promptLower.includes('fee') ||
      promptLower.includes('claim') || promptLower.includes('payer') || promptLower.includes('balance');

    if (cList && cList.length > 0) {
      const formatCPT = (c) =>
        `CPT ${c.code || 'Unknown'}: ${c.description || 'No description'} [Category: ${c.category || 'General'} | Avg Cost: $${c.cost || 0} | Expected Reimbursement: $${c.reimbursement || 0} | Avg Duration: ${c.average_duration || 0} mins]`;

      const scoredCpts = cList.map((c) => {
        const hay = `${c.code || ''} ${c.description || ''} ${c.category || ''}`.toLowerCase();
        const score = queryTokens.reduce((acc, tok) => (hay.includes(tok) ? acc + 1 : acc), 0);
        return { c, score };
      });
      scoredCpts.sort((a, b) => b.score - a.score);

      const cptCap = (cList.length <= 50 || isBillingOrProcedureQuery) ? 50 : 20;
      const displayList = scoredCpts.slice(0, cptCap).map((entry) => entry.c);
      contextParts.push(
        `--- COMPASS CPT CODES DATABASE (Showing ${displayList.length} of Total: ${cList.length} CPT Codes) ---\n` +
        displayList.map(formatCPT).join('\n')
      );
    }

    if (extraList && extraList.length > 0) {
      if (extraList.length <= 30 || isBillingOrProcedureQuery) {
        const displayExtras = extraList.slice(0, 30);
        const extraText = displayExtras.map((e, idx) =>
          `[Cost ID: ${e.id || idx + 1}] Related CPT: ${e.cpt_codes || e.code || 'All'} | Item: ${e.item_name || e.name || e.description || 'Extra Supply'} | Additional Cost: $${e.cost || e.amount || 0}`
        ).join('\n');
        contextParts.push(`--- OPERATING THEATER (OT) EXTRA COSTS & SUPPLIES (Showing ${displayExtras.length} of ${extraList.length} Items) ---\n${extraText}`);
      } else {
        contextParts.push(`--- OPERATING THEATER (OT) EXTRA COSTS (Total Items: ${extraList.length}) ---\nNote: Expanded when pricing or supply costs are requested.`);
      }
    }

    let assembled = deidentifyTextForAI(contextParts.join('\n\n'));
    if (assembled.length > MAX_CONTEXT_CHARS) {
      const truncationNote = '\n...[Context truncated to enforce 48,000-character budget]';
      assembled = assembled.slice(0, MAX_CONTEXT_CHARS - truncationNote.length) + truncationNote;
    }
    return assembled;
  };

  // ==========================================
  // Reliable HTTP-Based Continuous Live Voice Loop
  // ==========================================
  const startLiveVoice = async () => {
    liveLoopActiveRef.current = true;
    setLiveStatus('Starting Live Voice...');
    setLiveTranscript('Syncing with real-time ASC hospital database...');
    await refreshDatabaseContext();

    if ('webkitSpeechRecognition' in window || 'SpeechRecognition' in window) {
      startLiveListeningLoop();
    } else {
      setLiveStatus('Error: Voice Recognition Unsupported');
      setLiveTranscript('Your browser does not support Speech Recognition. Please use Chrome or Edge.');
    }
  };

  const startLiveListeningLoop = () => {
    if (!liveLoopActiveRef.current) return;
    if (isLiveMuted) {
      setLiveStatus('Paused (Muted)');
      return;
    }

    if (window.speechSynthesis) window.speechSynthesis.cancel();
    setIsAiSpeaking(false);
    
    const shortCode = selectedLang.split('-')[0].toUpperCase();
    setLiveStatus(`🟢 Listening (${shortCode})... Speak naturally!`);
    setLiveTranscript('Listening... ask any question about surgeries, surgeons, or hospital schedules in your selected language.');

    const SpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition;
    const recognition = new SpeechRecognition();
    liveRecognitionRef.current = recognition;
    recognition.lang = selectedLang;
    recognition.continuous = false;
    recognition.interimResults = true;

    let finalTxt = '';

    recognition.onresult = (event) => {
      let interimTxt = '';
      for (let i = event.resultIndex; i < event.results.length; ++i) {
        if (event.results[i].isFinal) {
          finalTxt += event.results[i][0].transcript;
        } else {
          interimTxt += event.results[i][0].transcript;
        }
      }
      if (finalTxt || interimTxt) {
        setLiveTranscript(finalTxt || interimTxt);
      }
    };

    recognition.onend = async () => {
      if (!liveLoopActiveRef.current) return;

      if (!finalTxt.trim()) {
        // If user stayed silent, briefly wait and re-listen automatically
        if (liveLoopActiveRef.current && !isLiveMuted) {
          setTimeout(() => startLiveListeningLoop(), 1000);
        }
        return;
      }

      // Query captured! Submit to Gemini with fallback protection
      setLiveStatus('⚡ Thinking & Checking ASC Database...');
      setLiveTranscript(`You asked: "${finalTxt}"\n\nConsulting real-time surgical records...`);

      const userMsg = {
        id: Date.now(),
        type: 'user',
        text: finalTxt,
        time: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
      };
      setMessages((prev) => [...prev, userMsg]);

      try {
        const latestData = await refreshDatabaseContext();
        const history = messages
          .filter(m => m.id !== 1 && (m.type === 'user' || m.type === 'bot'))
          .map(m => ({ role: m.type === 'bot' ? 'model' : 'user', text: m.text }));
        const contextData = prepareContextData(finalTxt, latestData);
        
        const botReply = await sendMessageToGemini(finalTxt, history, contextData);

        const botMsg = {
          id: Date.now() + 1,
          type: 'bot',
          text: botReply,
          time: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
        };
        setMessages((prev) => [...prev, botMsg]);

        setLiveTranscript(botReply);
        setLiveStatus('🔊 Speaking Reply...');
        setIsAiSpeaking(true);

        // Read out response using robust TTS synthesizer
        speakMessage(botReply, selectedLang, () => {
          setIsAiSpeaking(false);
          if (liveLoopActiveRef.current && !isLiveMuted) {
            setTimeout(() => startLiveListeningLoop(), 1000);
          }
        });

      } catch (err) {
        console.error("Live voice interaction error:", err);
        setLiveStatus("Error processing reply");
        setLiveTranscript(`Error: ${err.message}. Retrying in 3s...`);
        setTimeout(() => {
          if (liveLoopActiveRef.current && !isLiveMuted) startLiveListeningLoop();
        }, 3000);
      }
    };

    recognition.onerror = (e) => {
      console.warn("Speech recognition notice:", e.error);
      if (liveLoopActiveRef.current && e.error !== 'not-allowed' && e.error !== 'service-not-allowed') {
        setTimeout(() => startLiveListeningLoop(), 1500);
      } else if (e.error === 'not-allowed') {
        setLiveStatus('Microphone Access Denied');
        setLiveTranscript('Please enable microphone permissions in browser settings.');
        liveLoopActiveRef.current = false;
      }
    };

    try {
      recognition.start();
    } catch (e) {
      console.error("Failed to begin speech capture:", e);
    }
  };

  const stopLiveVoice = () => {
    liveLoopActiveRef.current = false;
    if (liveRecognitionRef.current) {
      try {
        liveRecognitionRef.current.stop();
      } catch (err) {
        console.debug('Stop live recognition notice:', err);
      }
    }
    if (window.speechSynthesis) {
      window.speechSynthesis.cancel();
    }
    setLiveStatus('Disconnected');
    setIsAiSpeaking(false);
  };

  const toggleLiveMute = () => {
    const nextMute = !isLiveMuted;
    setIsLiveMuted(nextMute);
    if (nextMute) {
      if (liveRecognitionRef.current) {
        try {
          liveRecognitionRef.current.stop();
        } catch (err) {
          console.debug('Mute live recognition notice:', err);
        }
      }
      setLiveStatus('Paused (Muted)');
    } else {
      if (liveLoopActiveRef.current) {
        startLiveListeningLoop();
      }
    }
  };

  const handleTabChange = (tab) => {
    if (tab === 'text' && liveStatus !== 'Disconnected') {
      stopLiveVoice();
    }
    setActiveTab(tab);
  };

  const toggleChat = () => {
    if (isOpen && liveStatus !== 'Disconnected') {
      stopLiveVoice();
    }
    setIsOpen(!isOpen);
  };

  const handleSend = async (e) => {
    e.preventDefault();
    if (!input.trim()) return;

    const userMessage = {
      id: Date.now(),
      type: 'user',
      text: input,
      time: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
    };

    setMessages((prev) => [...prev, userMessage]);
    setInput('');
    setIsLoading(true);

    const latestData = await refreshDatabaseContext();

    try {
      const history = messages
        .filter(m => m.id !== 1 && (m.type === 'user' || m.type === 'bot'))
        .map(m => ({ role: m.type === 'bot' ? 'model' : 'user', text: m.text }));

      const contextData = prepareContextData(userMessage.text, latestData);
      const botReply = await sendMessageToGemini(userMessage.text, history, contextData);

      if (isSoundOn) {
        speakMessage(botReply, selectedLang);
      }

      const botMessage = {
        id: Date.now() + 1,
        type: 'bot',
        text: botReply,
        time: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
      };

      setMessages((prev) => [...prev, botMessage]);
    } catch (err) {
      console.error('Gemini API Error:', err);
      const errorMessage = {
        id: Date.now() + 1,
        type: 'bot',
        text: `Sorry, I encountered an error communicating with the AI service. Details: ${err.message}. Please try again.`,
        time: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
      };
      setMessages((prev) => [...prev, errorMessage]);
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <div className="chatbot-container">
      {isOpen && (
        <div className="chatbot-window">
          {/* Header */}
          <div className="chatbot-header">
            <div className="chatbot-header-info">
              <div style={{ background: '#10b981', width: '8px', height: '8px', borderRadius: '50%' }}></div>
              <h3 className="chatbot-title">ASC Assistant</h3>
              <div className="chatbot-badge" title="HIPAA Compliant De-Identified Mode: No patient identifiers or contact details are sent to AI">
                <Lock size={12} />
                <span>AI • ZERO-PHI</span>
              </div>
            </div>
            <div style={{ display: 'flex', gap: '8px' }}>
              <button 
                className="chatbot-close-btn" 
                onClick={() => {
                  if (window.speechSynthesis) window.speechSynthesis.cancel();
                  setIsSoundOn(!isSoundOn);
                }} 
                aria-label="Toggle Sound"
                title={isSoundOn ? "Mute Spoken Replies" : "Enable Spoken Replies"}
              >
                {isSoundOn ? <Volume2 size={18} /> : <VolumeX size={18} />}
              </button>
              <button className="chatbot-close-btn" onClick={toggleChat} aria-label="Close Chat">
                <X size={18} />
              </button>
            </div>
          </div>

          {/* Mode Navigation Bar */}
          <div className="chatbot-mode-bar">
            <button
              type="button"
              className={`chatbot-mode-tab ${activeTab === 'text' ? 'active' : ''}`}
              onClick={() => handleTabChange('text')}
            >
              <MessageSquare size={14} />
              <span>Text Chat</span>
            </button>
            <button
              type="button"
              className={`chatbot-mode-tab ${activeTab === 'live' ? 'active' : ''}`}
              onClick={() => handleTabChange('live')}
            >
              <Radio size={14} />
              <span>Live AI Voice</span>
            </button>
          </div>

          {/* Spoken & Reply Language Selector Bar */}
          <div className="chatbot-lang-bar">
            <span>🗣️ Assistant Language:</span>
            <select 
              className="chatbot-lang-select"
              value={selectedLang}
              onChange={handleLanguageChange}
            >
              {SUPPORTED_LANGUAGES.map((lang) => (
                <option key={lang.code} value={lang.code}>
                  {lang.name}
                </option>
              ))}
            </select>
          </div>

          {/* Tab Content */}
          {activeTab === 'live' ? (
            <div className="live-voice-container">
              <div className="live-voice-status">
                <span className={`status-dot ${
                  liveStatus.includes('Listening') || liveStatus.includes('Speaking') ? (isAiSpeaking ? 'speaking' : 'connected') :
                  liveStatus.includes('Checking') || liveStatus.includes('Starting') ? 'connecting' : 'disconnected'
                }`}></span>
                <span>{liveStatus}</span>
              </div>

              <div className="live-orb-wrapper">
                <div 
                  className={`live-orb ${isAiSpeaking ? 'speaking' : ''}`}
                  style={{
                    transform: `scale(${isAiSpeaking ? 1.25 : 1})`,
                    cursor: liveStatus === 'Disconnected' || liveStatus.includes('Error') || liveStatus.includes('Denied') ? 'pointer' : 'default'
                  }}
                  onClick={() => {
                    if (liveStatus === 'Disconnected' || liveStatus.includes('Error') || liveStatus.includes('Denied')) {
                      startLiveVoice();
                    }
                  }}
                >
                  <Radio size={48} className="live-orb-icon" />
                </div>

                <div className="live-transcript-box">
                  {liveTranscript || "Click Start Conversation below to speak in Punjabi, Hindi, English, or any selected language!"}
                </div>
              </div>

              <div className="live-controls-row">
                {liveStatus === 'Disconnected' || liveStatus.includes('Error') || liveStatus.includes('Denied') ? (
                  <button type="button" className="live-action-btn start" onClick={startLiveVoice}>
                    <Play size={18} />
                    <span>Start Live Voice</span>
                  </button>
                ) : (
                  <>
                    <button 
                      type="button" 
                      className={`live-mute-btn ${isLiveMuted ? 'muted' : ''}`} 
                      onClick={toggleLiveMute}
                      title={isLiveMuted ? "Unmute Microphone" : "Mute Microphone"}
                    >
                      {isLiveMuted ? <MicOff size={20} /> : <Mic size={20} />}
                    </button>
                    <button type="button" className="live-action-btn stop" onClick={stopLiveVoice}>
                      <Square size={16} />
                      <span>End Conversation</span>
                    </button>
                  </>
                )}
              </div>
            </div>
          ) : (
            <>
              {/* Messages Area */}
              <div className="chatbot-messages">
                {messages.map((msg) => (
                  <div key={msg.id} className={`chat-message ${msg.type}`}>
                    <div style={{ whiteSpace: 'pre-wrap' }}>{msg.text}</div>
                    <span className="chat-time">{msg.time}</span>
                  </div>
                ))}
                {isLoading && (
                  <div className="chat-message bot" style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                    <div className="typing-indicator" style={{ display: 'flex', gap: '4px' }}>
                      <span style={{ width: '6px', height: '6px', background: '#94a3b8', borderRadius: '50%', animation: 'bounce 1.4s infinite ease-in-out both' }}></span>
                      <span style={{ width: '6px', height: '6px', background: '#94a3b8', borderRadius: '50%', animation: 'bounce 1.4s infinite ease-in-out both', animationDelay: '0.2s' }}></span>
                      <span style={{ width: '6px', height: '6px', background: '#94a3b8', borderRadius: '50%', animation: 'bounce 1.4s infinite ease-in-out both', animationDelay: '0.4s' }}></span>
                    </div>
                  </div>
                )}
                <div ref={messagesEndRef} />
              </div>

              {/* Input Area */}
              <form className="chatbot-input-area" onSubmit={handleSend}>
                <div className="chatbot-input-wrapper">
                  <button 
                    type="button"
                    className={`chatbot-mic-btn ${isListening ? 'listening' : ''}`}
                    onClick={toggleVoiceInput}
                    aria-label={isListening ? "Stop listening" : "Start voice input"}
                    style={{ 
                      background: 'none', 
                      border: 'none', 
                      cursor: 'pointer',
                      color: isListening ? '#ef4444' : 'inherit',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      padding: '4px'
                    }}
                  >
                    <Mic size={18} className="chatbot-mic-icon" />
                  </button>
                  <input
                    type="text"
                    className="chatbot-input"
                    placeholder={`Ask in ${SUPPORTED_LANGUAGES.find(l => l.code === selectedLang)?.name.split(' ')[0]}...`}
                    value={input}
                    onChange={(e) => setInput(e.target.value)}
                    disabled={isLoading}
                  />
                </div>
                <button 
                  type="submit" 
                  className="chatbot-send-btn" 
                  disabled={!input.trim() || isLoading}
                  aria-label="Send Message"
                >
                  <Send size={16} />
                </button>
              </form>
            </>
          )}
        </div>
      )}

      {/* Floating Toggle Button */}
      {!isOpen && (
        <button 
          className="chatbot-toggle-btn" 
          onClick={toggleChat}
          aria-label="Open AI Assistant"
        >
          <Sparkles size={24} />
        </button>
      )}
      
      {/* Inline style for typing animation */}
      <style>{`
        @keyframes bounce {
          0%, 80%, 100% { transform: scale(0); }
          40% { transform: scale(1); }
        }
      `}</style>
    </div>
  );
};

export default Chatbot;
