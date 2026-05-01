import { GoogleGenAI, Type } from "@google/genai";

const ai = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY });

export async function analyzeFloodTrend(reports: any[], location: string = "") {
  const reportSummary = reports.map(r => ({
    title: r.fields.title,
    country: r.fields.country?.[0]?.name,
    date: r.fields.date.created
  })).slice(0, 10);

  const locText = location ? `Özellikle ${location} bölgesi için odaklan.` : "";
  const prompt = `Aşağıdaki son sel raporlarını incele ve genel bir sel riski analizi yap. ${locText}
  Raporlar: ${JSON.stringify(reportSummary)}
  
  Lütfen şu formatta (JSON) cevap ver:
  {
    "riskLevel": "Düşük | Orta | Yüksek | Kritik",
    "summary": "Analiz özeti",
    "hotspots": ["Riskli bölgeler listesi"],
    "recommendations": ["Tavsiyeler listesi"]
  }`;

  try {
    const response = await ai.models.generateContent({
      model: "gemini-3-flash-preview",
      contents: prompt,
      config: {
        responseMimeType: "application/json",
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            riskLevel: { type: Type.STRING },
            summary: { type: Type.STRING },
            hotspots: { type: Type.ARRAY, items: { type: Type.STRING } },
            recommendations: { type: Type.ARRAY, items: { type: Type.STRING } }
          },
          required: ["riskLevel", "summary", "hotspots", "recommendations"]
        }
      }
    });

    return JSON.parse(response.text);
  } catch (error) {
    console.error("Gemini analiz hatası:", error);
    return {
      riskLevel: "Bilinmiyor",
      summary: "Analiz şu an yapılamıyor. Lütfen daha sonra tekrar deneyin.",
      hotspots: [],
      recommendations: []
    };
  }
}

export async function summarizeReport(reportContent: string) {
  const prompt = `Aşağıdaki sel raporu metnini kısaca özetle ve önemli noktaları belirt. 
  Metin: ${reportContent.substring(0, 2000)}
  
  Cevabı nazik ve profesyonel bir dille Türkçe olarak ver.`;

  const response = await ai.models.generateContent({
    model: "gemini-3-flash-preview",
    contents: prompt
  });

  return response.text;
}
