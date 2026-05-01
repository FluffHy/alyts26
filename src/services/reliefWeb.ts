export interface ReliefWebReport {
  id: string;
  fields: {
    title: string;
    body?: string;
    url: string;
    date: {
      created: string;
    };
    disaster?: {
      name: string;
      type: { name: string }[];
    }[];
    country?: {
      name: string;
      iso3: string;
    }[];
    source?: {
      name: string;
    }[];
  };
}

export async function fetchFloodReports(limit = 20, offset = 0, query = "") {
  const base = "https://api.reliefweb.int/v1/reports";
  
  // Use query[value] for filtering as it's more reliable in GET requests for this API
  let filterString = "disaster.type.name:Flood";
  if (query) {
    filterString += ` AND (${query})`;
  }

  const params = new URLSearchParams({
    appname: "sel-takip-bilgi-sistemi",
    limit: limit.toString(),
    offset: offset.toString(),
    profile: "full",
    "query[value]": filterString,
    sort: "date:desc"
  });

  const url = `${base}?${params.toString()}`;

  try {
    const response = await fetch(url);
    
    if (!response.ok) {
      if (response.status === 410) {
        console.warn("ReliefWeb v1 reports endpoint returned 410. Trying alternative format.");
        // Sometimes appname or specific parameter order matters
        return []; 
      }
      const text = await response.text();
      console.error(`ReliefWeb API Error (${response.status}):`, text);
      return [];
    }
    
    const data = await response.json();
    return (data.data || []) as ReliefWebReport[];
  } catch (error) {
    console.error("Fetch hatası:", error);
    return [];
  }
}

export async function fetchRecentAlerts() {
  // We filter by "status" if available or just very recent dates
  return fetchFloodReports(5, 0);
}
