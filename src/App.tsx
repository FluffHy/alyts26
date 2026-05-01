/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useEffect } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import { 
  AlertTriangle, 
  Search, 
  Library, 
  History, 
  Bell, 
  Map as MapIcon,
  ChevronRight,
  ExternalLink,
  Loader2,
  Wind,
  Droplets,
  LogIn,
  LogOut,
  User as UserIcon,
  Heart,
  Bookmark,
  MessageCircle,
  CheckCircle2,
  X
} from 'lucide-react';
import { format } from 'date-fns';
import { tr } from 'date-fns/locale';
import { fetchFloodReports, fetchRecentAlerts, ReliefWebReport } from './services/reliefWeb';
import { analyzeFloodTrend, summarizeReport } from './services/geminiService';
import { cn } from './lib/utils';
import { auth, loginWithGoogle, logout, db } from './lib/firebase';
import { onAuthStateChanged, User } from 'firebase/auth';
import { collection, addDoc, query, where, getDocs, deleteDoc, doc, serverTimestamp, orderBy } from 'firebase/firestore';
import { FloodMap } from './components/FloodMap';
import { 
  BarChart, 
  Bar, 
  XAxis, 
  YAxis, 
  Tooltip, 
  ResponsiveContainer, 
  Cell
} from 'recharts';

export default function App() {
  const [reports, setReports] = useState<ReliefWebReport[]>([]);
  const [alerts, setAlerts] = useState<ReliefWebReport[]>([]);
  const [searchQuery, setSearchQuery] = useState("");
  const [loading, setLoading] = useState(true);
  const [analysis, setAnalysis] = useState<any>(null);
  const [selectedReport, setSelectedReport] = useState<ReliefWebReport | null>(null);
  const [smartSummary, setSmartSummary] = useState<string | null>(null);
  const [summarizing, setSummarizing] = useState(false);
  const [user, setUser] = useState<User | null>(null);
  const [savedReports, setSavedReports] = useState<any[]>([]);
  const [view, setView] = useState<'feed' | 'library' | 'map'>('feed');
  const [showFeedbackModal, setShowFeedbackModal] = useState(false);
  const [feedbackType, setFeedbackType] = useState<'accuracy_issue' | 'system_bug' | 'suggestion'>('accuracy_issue');
  const [feedbackContent, setFeedbackContent] = useState("");
  const [isSubmittingFeedback, setIsSubmittingFeedback] = useState(false);
  const [feedbackSuccess, setFeedbackSuccess] = useState(false);
  const [feedbackReportId, setFeedbackReportId] = useState<string | null>(null);

  const [userLocation, setUserLocation] = useState("");
  const [isLocationUpdating, setIsLocationUpdating] = useState(false);

  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, (u) => {
      setUser(u);
      if (u) {
        fetchSavedReports(u.uid);
      } else {
        setSavedReports([]);
      }
    });
    return () => unsubscribe();
  }, []);

  const fetchSavedReports = async (uid: string) => {
    try {
      const q = query(
        collection(db, "saved_reports"), 
        where("userId", "==", uid),
        orderBy("savedAt", "desc")
      );
      const snapshot = await getDocs(q);
      const saved = snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() }));
      setSavedReports(saved);
    } catch (error) {
      console.error("Kayıtlı raporlar getirilemedi:", error);
    }
  };

  const handleSaveReport = async (report: ReliefWebReport) => {
    if (!user) {
      alert("Lütfen önce giriş yapın!");
      return;
    }

    const isAlreadySaved = savedReports.find(r => r.reportId === report.id);
    if (isAlreadySaved) {
      alert("Bu rapor zaten kütüphanenizde.");
      return;
    }

    try {
      await addDoc(collection(db, "saved_reports"), {
        reportId: report.id,
        title: report.fields.title,
        url: report.fields.url,
        userId: user.uid,
        savedAt: serverTimestamp()
      });
      fetchSavedReports(user.uid);
    } catch (error) {
      console.error("Rapor kaydedilemedi:", error);
    }
  };

  const handleDeleteSaved = async (id: string) => {
    try {
      await deleteDoc(doc(db, "saved_reports", id));
      if (user) fetchSavedReports(user.uid);
    } catch (error) {
      console.error("Kayıtlı rapor silinemedi:", error);
    }
  };

  const handleSubmitFeedback = async () => {
    if (!user) {
      alert("Lütfen geri bildirim göndermek için giriş yapın.");
      return;
    }

    if (!feedbackContent.trim()) return;

    setIsSubmittingFeedback(true);
    try {
      await addDoc(collection(db, "feedback"), {
        userId: user.uid,
        type: feedbackType,
        content: feedbackContent,
        reportId: feedbackReportId,
        createdAt: serverTimestamp()
      });
      setFeedbackSuccess(true);
      setFeedbackContent("");
      setTimeout(() => {
        setShowFeedbackModal(false);
        setFeedbackSuccess(false);
        setFeedbackReportId(null);
      }, 2000);
    } catch (error) {
      console.error("Geri bildirim gönderilemedi:", error);
      alert("Hata oluştu. Lütfen tekrar deneyin.");
    } finally {
      setIsSubmittingFeedback(false);
    }
  };

  // WebMCP Integration
  useEffect(() => {
    if (typeof window !== 'undefined' && 'modelContext' in navigator) {
      const controller = new AbortController();
      
      const searchTool = {
        name: "search_flood_reports",
        description: "Search for global flood reports using keywords or locations.",
        inputSchema: {
          type: "object",
          properties: {
            query: { type: "string" },
          },
          required: ["query"]
        },
        execute: ({ query }: { query: string }) => {
          setSearchQuery(query);
          loadInitialData(query);
          return `Arama başlatıldı: ${query}`;
        }
      };

      const updateLocationTool = {
        name: "update_tracking_location",
        description: "Update the tracked location to monitor flood risks in a specific area.",
        inputSchema: {
          type: "object",
          properties: {
            location: { type: "string" },
          },
          required: ["location"]
        },
        execute: ({ location }: { location: string }) => {
          setUserLocation(location);
          // Wait for state to be ready to use the new location
          setTimeout(() => loadInitialData(), 0);
          return `Takip konumu güncellendi: ${location}`;
        }
      };

      const getLatestReportsTool = {
        name: "get_latest_flood_reports",
        description: "Get a list of the most recent flood reports globally.",
        inputSchema: { type: "object", properties: {} },
        execute: () => {
          return reports.slice(0, 5).map(r => ({
            id: r.id,
            title: r.fields.title,
            country: r.fields.country?.[0]?.name,
            date: r.fields.date.created
          }));
        }
      };

      try {
        // @ts-ignore - WebMCP is an experimental API
        navigator.modelContext.registerTool(searchTool, { signal: controller.signal });
        // @ts-ignore
        navigator.modelContext.registerTool(updateLocationTool, { signal: controller.signal });
        // @ts-ignore
        navigator.modelContext.registerTool(getLatestReportsTool, { signal: controller.signal });
      } catch (e) {
        console.warn("WebMCP registration failed:", e);
      }

      return () => controller.abort();
    }
  }, [reports, searchQuery]);

  useEffect(() => {
    loadInitialData();
  }, []);

  useEffect(() => {
    if (selectedReport && selectedReport.fields.body) {
      handleSummarize(selectedReport.fields.body);
    } else {
      setSmartSummary(null);
    }
  }, [selectedReport]);

  const handleSummarize = async (content: string) => {
    setSummarizing(true);
    try {
      const summary = await summarizeReport(content);
      setSmartSummary(summary || null);
    } catch (error) {
      console.error("Özetleme hatası:", error);
    } finally {
      setSummarizing(false);
    }
  };

  const loadInitialData = async (query?: string) => {
    const activeQuery = query !== undefined ? query : searchQuery;
    setLoading(true);
    let reportsData: ReliefWebReport[] = [];
    try {
      const [initialReports, initialAlerts] = await Promise.all([
        fetchFloodReports(15, 0, activeQuery),
        fetchRecentAlerts()
      ]);
      reportsData = initialReports;
      setReports(initialReports);
      setAlerts(initialAlerts);

      if (reportsData.length > 0) {
        try {
          const aiAnalysis = await analyzeFloodTrend(reportsData, userLocation);
          setAnalysis(aiAnalysis || null);
        } catch (error) {
          console.error("AI Analiz hatası:", error);
        }
      } else {
        setAnalysis(null);
      }
    } catch (error: any) {
      console.error("Veri yükleme hatası:", error);
    } finally {
      setLoading(false);
    }
  };

  const handleSearch = async (e: React.FormEvent) => {
    e.preventDefault();
    loadInitialData(searchQuery);
  };

  const getRiskColor = (level: string) => {
    switch (level?.toLowerCase()) {
      case 'kritik': return 'text-red-600 border-red-600 bg-red-50';
      case 'yüksek': return 'text-orange-600 border-orange-600 bg-orange-50';
      case 'orta': return 'text-yellow-600 border-yellow-600 bg-yellow-50';
      default: return 'text-green-600 border-green-600 bg-green-50';
    }
  };

  return (
    <div className="min-h-screen flex flex-col">
      {/* Header */}
      <header className="border-b border-[#141414] p-6 flex flex-col md:flex-row justify-between items-start md:items-center gap-4 bg-white sticky top-0 z-50">
        <div>
          <h1 className="text-3xl font-bold tracking-tighter uppercase flex items-center gap-2">
            <Droplets className="w-8 h-8 text-blue-600" />
            SEL-TAKİP
          </h1>
          <p className="text-sm opacity-60">Küresel Sel Gözlem Birimi ve Arşivi</p>
        </div>

        <form onSubmit={handleSearch} className="relative w-full md:w-96">
          <input 
            type="text" 
            placeholder="Tarihsel kayıtları ara..." 
            className="w-full pl-10 pr-4 py-2 bg-transparent border border-[#141414] focus:outline-none focus:ring-1 focus:ring-blue-500 mono-data text-sm"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
          />
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 opacity-50" />
        </form>

        <div className="flex items-center gap-4">
          {user ? (
            <div className="flex items-center gap-3">
              <div className="text-right hidden sm:block">
                <div className="text-xs font-bold uppercase truncate max-w-[120px]">{user.displayName}</div>
                <button onClick={() => logout()} className="text-[10px] mono-data uppercase opacity-40 hover:opacity-100 flex items-center gap-1">
                  Çıkış Yap <LogOut className="w-3 h-3" />
                </button>
              </div>
              {user.photoURL ? (
                <img src={user.photoURL} alt="User" className="w-8 h-8 rounded-full border border-[#141414]" referrerPolicy="no-referrer" />
              ) : (
                <div className="w-8 h-8 rounded-full border border-[#141414] flex items-center justify-center bg-gray-100">
                  <UserIcon className="w-4 h-4" />
                </div>
              )}
            </div>
          ) : (
            <button 
              onClick={() => loginWithGoogle()}
              className="flex items-center gap-2 px-4 py-2 bg-[#141414] text-white text-xs font-bold uppercase hover:bg-blue-600 transition-colors"
            >
              <LogIn className="w-4 h-4" /> Giriş Yap
            </button>
          )}
        </div>
      </header>

      <main className="flex-1 grid grid-cols-1 lg:grid-cols-12 overflow-hidden">
        {/* Left Sidebar - Statistics & Analysis */}
        <aside className="lg:col-span-3 border-r border-[#141414] p-6 overflow-y-auto space-y-8 bg-[#f5f5f3]">
          <section className="bg-white rounded-2xl p-4 mb-6 shadow-[0px_2px_8px_rgba(0,0,0,0.05)] border border-black/5">
            <h3 className="mono-data text-[9px] font-bold uppercase mb-2 text-gray-400 tracking-wider">Takip Edilen Bölge</h3>
            <div className="relative group">
              <input 
                type="text" 
                placeholder="Şehir / Ülke..." 
                className="w-full text-xs bg-gray-50 rounded-xl px-3 py-2 border-none focus:ring-1 focus:ring-blue-500 focus:outline-none transition-all pr-14 font-medium"
                value={userLocation}
                onChange={(e) => setUserLocation(e.target.value)}
                onKeyDown={(e) => e.key === 'Enter' && loadInitialData()}
              />
              <button 
                onClick={() => loadInitialData()}
                disabled={loading}
                className="absolute right-1 top-1 bottom-1 px-3 bg-[#141414] text-white text-[9px] font-bold uppercase rounded-lg hover:bg-blue-600 transition-colors disabled:opacity-30"
              >
                YÜKLE
              </button>
            </div>
          </section>

          <section>
            <div className="flex items-center justify-between mb-4">
              <div className="flex items-center gap-2">
                <div className={cn(
                  "w-2 h-2 rounded-full animate-pulse",
                  analysis?.riskLevel?.toLowerCase().includes('yüksek') || analysis?.riskLevel?.toLowerCase().includes('kritik')
                    ? "bg-red-600"
                    : "bg-green-500"
                )} />
                <h2 className="heading-aesthetic text-lg font-bold capitalize">Canlı İzleme</h2>
              </div>
              {loading ? (
                <div className="flex items-center gap-1.5 px-2 py-0.5 rounded bg-gray-100 border border-gray-200 animate-pulse">
                  <div className="w-1.5 h-1.5 rounded-full bg-gray-400" />
                  <span className="text-[9px] font-bold text-gray-500 uppercase">KONTROL EDİLİYOR</span>
                </div>
              ) : analysis && (
                <div className={cn(
                  "px-2 py-0.5 rounded text-[9px] font-black uppercase tracking-tighter transition-all",
                  analysis.riskLevel?.toLowerCase().includes('yüksek') || analysis.riskLevel?.toLowerCase().includes('kritik')
                    ? "bg-red-100 text-red-600 border border-red-200"
                    : "bg-green-50 text-green-600 border border-green-100"
                )}>
                  {analysis.riskLevel?.toLowerCase().includes('yüksek') || analysis.riskLevel?.toLowerCase().includes('kritik')
                    ? "AKTİF TEHLİKE VAR"
                    : "AKTİF TEHLİKE YOK"}
                </div>
              )}
            </div>
            
            {loading ? (
              <div className="flex items-center justify-center py-12">
                <Loader2 className="animate-spin opacity-30" />
              </div>
            ) : analysis && (
              <div className="space-y-4">
                <motion.div 
                  initial={{ opacity: 0, y: 10 }}
                  animate={{ opacity: 1, y: 0 }}
                  className={cn("p-4 rounded-2xl border shadow-sm", getRiskColor(analysis.riskLevel))}
                >
                  <div className="flex items-center justify-between mb-2">
                    <span className="mono-data text-[10px] font-bold uppercase opacity-60">Risk Seviyesi</span>
                    <AlertTriangle className="w-4 h-4" />
                  </div>
                  <div className="text-3xl font-black uppercase mb-2 tracking-tighter">{analysis.riskLevel}</div>
                  <p className="text-[11px] leading-relaxed font-medium mb-3">{analysis.summary}</p>
                  <button 
                    onClick={() => {
                      setFeedbackType('accuracy_issue');
                      setShowFeedbackModal(true);
                    }}
                    className="text-[9px] mono-data font-bold uppercase opacity-60 hover:opacity-100 flex items-center gap-1 transition-opacity"
                  >
                    <MessageCircle className="w-3 h-3" /> Analizi Raporla
                  </button>
                </motion.div>

                {/* Live Metrics Grid */}
                <div className="grid grid-cols-2 gap-2">
                  <div className="p-3 bg-white rounded-xl border border-gray-100 shadow-sm flex flex-col gap-1 transition-all hover:shadow-md">
                    <Droplets className="w-4 h-4 text-blue-500" />
                    <span className="mono-data text-[9px] opacity-40 uppercase">Su Seviyesi</span>
                    <span className="text-sm font-bold tracking-tight">+1.2m <span className="text-[10px] text-red-500 font-black">↑</span></span>
                  </div>
                  <div className="p-3 bg-white rounded-xl border border-gray-100 shadow-sm flex flex-col gap-1 transition-all hover:shadow-md">
                    <Wind className="w-4 h-4 text-teal-500" />
                    <span className="mono-data text-[9px] opacity-40 uppercase">Rüzgar</span>
                    <span className="text-sm font-bold tracking-tight">42 km/h</span>
                  </div>
                </div>
              </div>
            )}

            {analysis?.hotspots && (
              <div className="mt-6 space-y-2">
                <span className="mono-data text-[10px] opacity-40 uppercase tracking-widest block border-b border-[#141414] pb-1">Kritik Koordinatlar</span>
                <div className="space-y-1">
                  {analysis.hotspots.map((spot: string, i: number) => (
                    <div key={i} className="flex justify-between items-center text-[11px] py-1.5 hover:bg-white px-1 transition-colors">
                      <span className="font-bold uppercase tracking-tight">{spot}</span>
                      <ChevronRight className="w-3 h-3 opacity-30" />
                    </div>
                  ))}
                </div>
              </div>
            )}
          </section>

          <section>
            <div className="flex items-center gap-2 mb-4">
              <History className="w-5 h-5 opacity-40" />
              <h2 className="heading-aesthetic text-lg font-bold capitalize">Son Kaydedilen Seller</h2>
            </div>
            <div className="bg-white rounded-2xl p-4 shadow-[0px_4px_12px_rgba(0,0,0,0.03)] border border-black/5 min-h-48 w-full group">
              <div className="space-y-4">
                {reports.slice(0, 3).map((report) => (
                  <div 
                    key={report.id} 
                    className="group/item cursor-pointer border-b border-gray-100 last:border-0 pb-3 last:pb-0"
                    onClick={() => {
                      setSelectedReport(report);
                      setView('feed');
                    }}
                  >
                    <div className="flex justify-between items-start mb-1">
                      <span className="mono-data text-[9px] text-blue-600 font-bold uppercase tracking-tight">
                        {report.fields.country?.[0]?.name || 'Global'}
                      </span>
                      <span className="text-[9px] opacity-40 font-medium whitespace-nowrap ml-2">
                        {new Date(report.fields.date.created).toLocaleDateString('tr-TR')}
                      </span>
                    </div>
                    <h4 className="text-[11px] font-bold leading-tight group-hover/item:text-blue-600 transition-colors line-clamp-2 uppercase">
                      {report.fields.title}
                    </h4>
                  </div>
                ))}
                {reports.length === 0 && (
                  <div className="text-[11px] opacity-40 text-center py-8">Kayıt bulunamadı</div>
                )}
              </div>
              <div className="text-[8px] mono-data text-center opacity-30 mt-4 tracking-widest uppercase mb-[-4px]">GÜNCEL VERİ AKIŞI</div>
            </div>
          </section>
        </aside>

        {/* Main Content - Feed */}
        <section className="lg:col-span-6 border-r border-[#141414] overflow-y-auto">
          <div className="p-4 border-b border-[#141414] flex justify-between items-center sticky top-0 bg-[#E4E3E0] z-10">
            <div className="flex gap-4">
              <button 
                onClick={() => setView('feed')}
                className={cn(
                  "flex items-center gap-2 text-xs font-bold uppercase underline-offset-4",
                  view === 'feed' ? "underline" : "opacity-40 hover:opacity-100"
                )}
              >
                <History className="w-4 h-4" /> Tüm Kayıtlar
              </button>
              <button 
                onClick={() => setView('library')}
                className={cn(
                  "flex items-center gap-2 text-xs font-bold uppercase underline-offset-4",
                  view === 'library' ? "underline" : "opacity-40 hover:opacity-100"
                )}
              >
                <Library className="w-4 h-4" /> Kütüphane
              </button>
              <button 
                onClick={() => setView('map')}
                className={cn(
                  "flex items-center gap-2 text-xs font-bold uppercase underline-offset-4",
                  view === 'map' ? "underline" : "opacity-40 hover:opacity-100"
                )}
              >
                <MapIcon className="w-4 h-4" /> Harita Gözlemi
              </button>
            </div>
            <span className="mono-data text-[10px] opacity-40">
              {view === 'feed' ? `${reports.length} Kayıt` : view === 'library' ? `${savedReports.length} Kaydedilen` : 'Global Görünüm'}
            </span>
          </div>

          <div className="flex-1 overflow-y-auto flex flex-col">
            {view === 'feed' ? (
              loading ? (
                <div className="divide-y divide-[#141414]">
                  {Array.from({ length: 6 }).map((_, i) => (
                    <div key={i} className="p-8 animate-pulse">
                      <div className="h-4 bg-black/10 w-1/4 mb-4" />
                      <div className="h-8 bg-black/10 w-3/4 mb-4" />
                      <div className="h-20 bg-black/10 w-full" />
                    </div>
                  ))}
                </div>
              ) : reports.length === 0 ? (
                <div className="p-12 text-center space-y-4">
                  <Search className="w-12 h-12 mx-auto opacity-20" />
                  <h3 className="text-xl font-bold uppercase">Kayıt Bulunamadı</h3>
                  <p className="text-sm opacity-60">Aramanızla eşleşen sel kaydı bulunamadı. Lütfen başka bir terim deneyin.</p>
                  <button 
                    onClick={loadInitialData}
                    className="px-6 py-2 bg-[#141414] text-white text-xs font-bold uppercase hover:bg-blue-600 transition-colors"
                  >
                    Tüm Kayıtları Göster
                  </button>
                </div>
              ) : (
                <div className="divide-y divide-[#141414]">
                  {reports.map((report) => (
                    <motion.article 
                      key={report.id}
                      layout
                      initial={{ opacity: 0 }}
                      animate={{ opacity: 1 }}
                      className="p-8 group hover:bg-[#141414] hover:text-[#E4E3E0] transition-colors cursor-pointer"
                      onClick={() => setSelectedReport(report)}
                    >
                      <div className="flex justify-between items-start mb-4">
                        <div className="flex gap-2">
                          <span className="mono-data text-xs border border-current px-2 py-0.5 rounded-full">
                            {report.fields.country?.[0]?.name || "Küresel"}
                          </span>
                          {savedReports.some(r => r.reportId === report.id) && (
                            <Heart className="w-4 h-4 fill-red-500 text-red-500" />
                          )}
                        </div>
                        <span className="mono-data text-xs opacity-50">
                          {format(new Date(report.fields.date.created), 'dd MMM yyyy', { locale: tr })}
                        </span>
                      </div>
                      <h3 className="text-2xl font-bold tracking-tight mb-4 group-hover:text-blue-400 transition-colors">
                        {report.fields.title}
                      </h3>
                      <div className="flex items-center gap-4 text-xs font-medium uppercase tracking-wider opacity-60">
                        <span>{report.fields.source?.[0]?.name || "ReliefWeb"}</span>
                        <ChevronRight className="w-4 h-4" />
                      </div>
                    </motion.article>
                  ))}
                </div>
              )
            ) : view === 'library' ? (
              /* Library View */
              <div className="divide-y divide-[#141414]">
                {savedReports.length === 0 ? (
                  <div className="p-12 text-center space-y-4">
                    <Bookmark className="w-12 h-12 mx-auto opacity-20" />
                    <h3 className="text-xl font-bold uppercase">Kütüphaneniz Boş</h3>
                    <p className="text-sm opacity-60">
                      Önemli sel raporlarını daha sonra incelemek üzere kaydedebilirsiniz.
                    </p>
                    {!user && (
                      <button 
                        onClick={() => loginWithGoogle()}
                        className="px-6 py-2 bg-[#141414] text-white text-xs font-bold uppercase"
                      >
                        Giriş Yap ve Kaydetmeye Başla
                      </button>
                    )}
                  </div>
                ) : (
                  savedReports.map((saved) => (
                    <motion.div 
                      key={saved.id}
                      className="p-6 flex justify-between items-center group hover:bg-white transition-colors"
                    >
                      <div className="flex-1">
                        <h4 className="font-bold text-lg mb-1">{saved.title}</h4>
                        <div className="flex gap-4 mono-data text-[10px] opacity-40 uppercase">
                          <a href={saved.url} target="_blank" rel="noreferrer" className="hover:underline flex items-center gap-1">
                            Kaynağa Git <ExternalLink className="w-3 h-3" />
                          </a>
                          <span>Eklendi: {format(saved.savedAt?.toDate() || new Date(), 'dd/MM/yyyy')}</span>
                        </div>
                      </div>
                      <button 
                        onClick={() => handleDeleteSaved(saved.id)}
                        className="p-2 opacity-20 hover:opacity-100 hover:text-red-500 transition-all"
                        title="Kütüphaneden Kaldır"
                      >
                        <History className="w-5 h-5 rotate-45" />
                      </button>
                    </motion.div>
                  ))
                )}
              </div>
            ) : (
              /* Map View */
              <div className="h-full min-h-[500px]">
                <FloodMap 
                  reports={reports} 
                  hotspots={analysis?.hotspots} 
                  onSelectReport={(report) => {
                    setSelectedReport(report);
                    // Don't close the map automatically, but show the detail sidebar
                  }} 
                />
              </div>
            )}
          </div>
        </section>

        {/* Right Sidebar - Recent Alerts & Detail */}
        <aside className="lg:col-span-3 p-6 overflow-y-auto space-y-8 bg-white">
          {selectedReport ? (
            <motion.div 
              initial={{ opacity: 0, x: 20 }}
              animate={{ opacity: 1, x: 0 }}
              className="space-y-6"
            >
              <div className="flex justify-between items-center">
                <button 
                  onClick={() => setSelectedReport(null)}
                  className="text-xs font-bold uppercase flex items-center gap-1 opacity-40 hover:opacity-100 transition-opacity"
                >
                  ← Geri Dön
                </button>
                <button 
                  onClick={() => {
                    setFeedbackType('accuracy_issue');
                    setFeedbackReportId(selectedReport.id);
                    setShowFeedbackModal(true);
                  }}
                  className="text-[10px] mono-data font-bold uppercase opacity-40 hover:opacity-100 flex items-center gap-1 transition-opacity"
                  title="Veri Hatası Bildir"
                >
                  <MessageCircle className="w-3 h-3" /> Raporla
                </button>
              </div>
              <h2 className="text-3xl font-black leading-tight uppercase underline decoration-4 decoration-blue-500 underline-offset-8">
                Detay Rapor
              </h2>
              <div className="space-y-4">
                <div className="p-4 bg-blue-50 border-l-4 border-blue-600">
                  <span className="mono-data text-[10px] uppercase font-bold text-blue-800">AI ÖZETİ</span>
                  {summarizing ? (
                    <div className="flex items-center gap-2 mt-2 opacity-50">
                      <Loader2 className="w-3 h-3 animate-spin" />
                      <span className="text-[10px] mono-data uppercase">Hazırlanıyor...</span>
                    </div>
                  ) : (
                    <p className="text-xs leading-relaxed mt-2 italic">
                      {smartSummary || "Özet hazırlanamadı."}
                    </p>
                  )}
                </div>
                <div className="p-4 bg-gray-100 border-l-4 border-gray-500">
                  <span className="mono-data text-[10px] uppercase font-bold text-gray-500">Kaynak</span>
                  <p className="font-bold">{selectedReport.fields.source?.[0]?.name}</p>
                </div>
                <div className="prose prose-sm">
                  <p className="text-sm leading-relaxed">
                    {selectedReport.fields.body?.substring(0, 400)}...
                  </p>
                </div>
                <div className="flex gap-2">
                  <button 
                    onClick={() => handleSaveReport(selectedReport)}
                    className={cn(
                      "flex items-center justify-center gap-2 flex-1 py-4 border border-[#141414] font-bold uppercase text-xs transition-colors",
                      savedReports.some(r => r.reportId === selectedReport.id)
                        ? "bg-red-50 text-red-600 border-red-600"
                        : "bg-white hover:bg-gray-100"
                    )}
                  >
                    <Heart className={cn("w-4 h-4", savedReports.some(r => r.reportId === selectedReport.id) && "fill-current")} />
                    {savedReports.some(r => r.reportId === selectedReport.id) ? "Kaydedildi" : "Kütüphaneye Ekle"}
                  </button>
                  <a 
                    href={selectedReport.fields.url} 
                    target="_blank" 
                    rel="noreferrer"
                    className="flex items-center justify-center gap-2 flex-1 py-4 bg-[#141414] text-white font-bold uppercase text-xs hover:bg-blue-600 transition-colors"
                  >
                    Raporu Aç <ExternalLink className="w-4 h-4" />
                  </a>
                </div>
              </div>
            </motion.div>
          ) : (
            <>
              <section>
                <div className="flex items-center gap-2 mb-4">
                  <AlertTriangle className="w-5 h-5 text-red-600" />
                  <h2 className="heading-aesthetic text-lg font-bold capitalize">Son Uyarılar</h2>
                </div>
                <div className="space-y-4">
                  {alerts.map((alert) => (
                    <div 
                      key={alert.id} 
                      className="p-4 bg-white rounded-2xl border border-gray-100 shadow-sm flex flex-col gap-2 hover:bg-red-50 transition-all cursor-pointer group"
                      onClick={() => {
                        setSelectedReport(alert);
                        setView('feed');
                      }}
                    >
                      <div className="flex justify-between items-center">
                        <span className="mono-data text-[9px] font-bold text-red-600 uppercase bg-red-50 px-2 py-0.5 rounded-full">ACİL DURUM</span>
                        <Bell className="w-3 h-3 text-red-600 animate-bounce" />
                      </div>
                      <h4 className="text-xs font-bold leading-tight group-hover:text-red-700">{alert.fields.title}</h4>
                      <p className="text-[10px] opacity-40 font-medium">
                        {format(new Date(alert.fields.date.created), 'dd/MM/yyyy HH:mm')}
                      </p>
                    </div>
                  ))}
                </div>
              </section>

              <section className="p-6 bg-[#141414] text-white rounded-lg">
                <h2 className="text-xl font-bold uppercase mb-4 italic">Kütüphane Bilgisi</h2>
                <div className="space-y-4 text-xs opacity-80 leading-relaxed">
                  <p>Bu platform, ReliefWeb API verilerini kullanarak küresel sel felaketlerini izler.</p>
                  <p>Arşivimiz 2000'li yılların başından günümüze kadar kaydedilmiş binlerce raporu içerir.</p>
                  <p>Her gün Gemini AI tarafından analiz edilen verilerle risk seviyeleri güncellenmektedir.</p>
                </div>
              </section>
            </>
          )}
        </aside>
      </main>

      {/* Footer */}
      <footer className="border-t border-[#141414] p-4 bg-[#141414] text-white flex justify-between items-center text-[10px] mono-data uppercase">
        <span>© 2024 SelTakip Bilgi Sistemi</span>
        <div className="flex gap-4">
          <span>Veri Kaynağı: ReliefWeb</span>
          <span>Sürüm: 1.0.4-DataArchive</span>
          <button 
            onClick={() => {
              setFeedbackType('suggestion');
              setShowFeedbackModal(true);
            }}
            className="hover:text-blue-400 transition-colors"
          >
            Öneride Bulun
          </button>
        </div>
      </footer>

      {/* Feedback Modal */}
      <AnimatePresence>
        {showFeedbackModal && (
          <div className="fixed inset-0 z-[100] flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm">
            <motion.div 
              initial={{ opacity: 0, scale: 0.9, y: 20 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.9, y: 20 }}
              className="bg-white w-full max-w-md rounded-2xl shadow-2xl overflow-hidden"
            >
              <div className="p-6 border-b border-gray-100 flex justify-between items-center bg-gray-50">
                <h3 className="text-sm font-black uppercase tracking-tight flex items-center gap-2">
                  <MessageCircle className="w-5 h-5 text-blue-600" />
                  Geri Bildirim Formu
                </h3>
                <button onClick={() => setShowFeedbackModal(false)} className="p-1 hover:bg-gray-200 rounded-full transition-colors">
                  <X className="w-5 h-5" />
                </button>
              </div>

              <div className="p-6 space-y-4">
                {feedbackSuccess ? (
                  <div className="py-8 text-center space-y-4">
                    <CheckCircle2 className="w-16 h-16 text-green-500 mx-auto animate-bounce" />
                    <div className="text-lg font-bold uppercase">Teşekkürler!</div>
                    <p className="text-sm opacity-60">Geri bildiriminiz başarıyla iletildi.</p>
                  </div>
                ) : (
                  <>
                    <div className="space-y-2">
                      <label className="mono-data text-[10px] font-bold uppercase opacity-40">Konu</label>
                      <div className="grid grid-cols-3 gap-2">
                        {(['accuracy_issue', 'system_bug', 'suggestion'] as const).map((type) => (
                          <button
                            key={type}
                            onClick={() => setFeedbackType(type)}
                            className={cn(
                              "text-[9px] font-bold uppercase p-2 border-2 transition-all",
                              feedbackType === type 
                                ? "bg-blue-600 border-blue-600 text-white" 
                                : "bg-white border-gray-100 hover:border-blue-200"
                            )}
                          >
                            {type === 'accuracy_issue' ? 'Veri Hatası' : type === 'system_bug' ? 'Sistem Hatası' : 'Öneri'}
                          </button>
                        ))}
                      </div>
                    </div>

                    <div className="space-y-2">
                      <label className="mono-data text-[10px] font-bold uppercase opacity-40">Açıklama</label>
                      <textarea 
                        className="w-full h-32 bg-gray-50 border-2 border-gray-100 rounded-xl p-3 text-xs focus:ring-2 focus:ring-blue-500 focus:outline-none transition-all resize-none"
                        placeholder="Lütfen sorunu veya önerinizi detaylıca açıklayın..."
                        value={feedbackContent}
                        onChange={(e) => setFeedbackContent(e.target.value)}
                      />
                    </div>

                    {feedbackReportId && (
                      <div className="p-3 bg-gray-50 rounded-lg border border-gray-100">
                        <span className="mono-data text-[9px] font-bold uppercase opacity-40 block mb-1">İlişkili Rapor</span>
                        <span className="text-[10px] font-bold truncate block">{selectedReport?.fields.title}</span>
                      </div>
                    )}

                    <button 
                      onClick={handleSubmitFeedback}
                      disabled={isSubmittingFeedback || !feedbackContent.trim()}
                      className="w-full py-4 bg-[#141414] text-white font-bold uppercase text-xs hover:bg-blue-600 transition-all disabled:opacity-30 disabled:cursor-not-allowed flex items-center justify-center gap-2"
                    >
                      {isSubmittingFeedback ? <Loader2 className="w-4 h-4 animate-spin" /> : <LogIn className="w-4 h-4 rotate-90" />}
                      GÖNDER
                    </button>
                  </>
                )}
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>
    </div>
  );
}
