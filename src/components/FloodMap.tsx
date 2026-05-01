import React from 'react';
import { MapContainer, TileLayer, Marker, Popup, useMap } from 'react-leaflet';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { ReliefWebReport } from '../services/reliefWeb';

// Fix for default marker icons in Leaflet with React
// @ts-ignore
delete L.Icon.Default.prototype._getIconUrl;
L.Icon.Default.mergeOptions({
  iconRetinaUrl: 'https://unpkg.com/leaflet@1.7.1/dist/images/marker-icon-2x.png',
  iconUrl: 'https://unpkg.com/leaflet@1.7.1/dist/images/marker-icon.png',
  shadowUrl: 'https://unpkg.com/leaflet@1.7.1/dist/images/marker-shadow.png',
});

interface FloodMapProps {
  reports: ReliefWebReport[];
  hotspots?: string[];
  onSelectReport: (report: ReliefWebReport) => void;
}

// Simple country coordinate mapping for visualization
const countryCoords: Record<string, [number, number]> = {
  "Afghanistan": [33.93911, 67.709953],
  "Brazil": [-14.235004, -51.92528],
  "China": [35.86166, 104.195397],
  "India": [20.593684, 78.96288],
  "Indonesia": [-0.789275, 113.921327],
  "Kenya": [-1.286389, 36.817223],
  "Nigeria": [9.081999, 8.675277],
  "Pakistan": [30.375321, 69.345116],
  "Philippines": [12.879721, 121.774017],
  "USA": [37.09024, -95.712891],
  "Turkey": [38.963745, 35.243322],
  "Vietnam": [14.058324, 108.277199],
  "Bangladesh": [23.684994, 90.356331],
  "DRC": [4.038333, 21.758664],
  "Ethiopia": [9.145, 40.489673],
  "Tanzania": [-6.369028, 34.888822],
  "Burundi": [-3.373056, 29.918886],
  "Somalia": [5.152149, 46.199616],
  "Sudan": [12.862807, 30.217636],
  "South Sudan": [6.876992, 31.306979],
  "Zambia": [-13.133897, 27.849332],
  "Malawi": [-13.254308, 34.301525],
  "Mozambique": [-18.665695, 35.529562],
  "Madagascar": [-18.766947, 46.869107],
  "Slovenia": [46.151241, 14.995463],
  "Greece": [39.074208, 21.824312],
  "Libya": [26.3351, 17.228331],
  "Myanmar": [21.916221, 95.955974],
  "Thailand": [15.870032, 100.992541],
  "Malaysia": [4.210484, 101.975766],
  "Colombia": [4.570868, -74.297333],
  "Peru": [-9.189967, -75.015152],
  "Australia": [-25.274398, 133.775136],
  "Kazakhstan": [48.019572, 66.923684],
  "Russia": [61.52401, 105.318756],
  "United Kingdom": [55.378051, -3.435973],
  "Germany": [51.165691, 10.451526],
  "France": [46.227638, 2.213749],
  "Spain": [40.463667, -3.74922],
  "Italy": [41.87194, 12.56738],
};

const HotspotMarkers = ({ hotspots }: { hotspots?: string[] }) => {
  if (!hotspots) return null;
  
  return (
    <>
      {hotspots.map((spot, i) => {
        const coords = countryCoords[spot];
        if (!coords) return null;
        
        return (
          <Marker 
            key={`hotspot-${i}`} 
            position={coords}
            icon={L.divIcon({
              className: 'custom-div-icon',
              html: `<div style="background-color:rgba(220, 38, 38, 0.4); width: 60px; height: 60px; border-radius: 50%; border: 3px solid #dc2626; display: flex; align-items: center; justify-content: center; animation: pulse 3s infinite;"><div style="background-color:#dc2626; width: 10px; height: 10px; border-radius: 50%;"></div></div>`,
              iconSize: [60, 60],
              iconAnchor: [30, 30]
            })}
          >
            <Popup>
              <div className="p-1">
                <h4 className="font-bold text-red-600 uppercase text-[10px] tracking-tighter">AI ANALİZİ: KRİTİK RİSK</h4>
                <p className="text-sm font-black">{spot.toUpperCase()}</p>
                <p className="text-[10px] opacity-70 italic">Sistem tarafından tespit edilen anlık sel riski odağı.</p>
              </div>
            </Popup>
          </Marker>
        );
      })}
    </>
  );
};

export const FloodMap: React.FC<FloodMapProps> = ({ reports, hotspots, onSelectReport }) => {
  // Group reports by country to avoid marker overlap
  const reportsByCountry = reports.reduce((acc, report) => {
    const country = report.fields.country?.[0]?.name || "Global";
    if (!acc[country]) acc[country] = [];
    acc[country].push(report);
    return acc;
  }, {} as Record<string, ReliefWebReport[]>);

  return (
    <div className="h-full w-full relative z-0">
      <MapContainer 
        center={[20, 0]} 
        zoom={2} 
        scrollWheelZoom={true} 
        style={{ height: '100%', width: '100%', background: '#E4E3E0' }}
      >
        <TileLayer
          attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors &copy; <a href="https://carto.com/attributions">CARTO</a>'
          url="https://{s}.basemaps.cartocdn.com/light_all/{z}/{x}/{y}{r}.png"
        />
        
        <HotspotMarkers hotspots={hotspots} />
        
        {(Object.entries(reportsByCountry) as [string, ReliefWebReport[]][]).map(([country, countryReports]) => {
          const coords = countryCoords[country];
          if (!coords) return null;
          
          return (
            <Marker key={country} position={coords}>
              <Popup className="custom-popup">
                <div className="p-2 space-y-3 min-w-[200px]">
                  <h4 className="font-bold text-xs uppercase border-b border-black/10 pb-1 flex justify-between">
                    <span>{country}</span>
                    <span className="text-gray-400">{countryReports.length} Rapor</span>
                  </h4>
                  <div className="max-h-40 overflow-y-auto space-y-2">
                    {countryReports.map(r => (
                      <div key={r.id} className="group">
                        <button 
                          onClick={() => onSelectReport(r)}
                          className="text-[11px] font-medium text-left leading-tight hover:text-blue-600 transition-colors block w-full"
                        >
                          • {r.fields.title}
                        </button>
                      </div>
                    ))}
                  </div>
                </div>
              </Popup>
            </Marker>
          );
        })}
      </MapContainer>

      <style dangerouslySetInnerHTML={{ __html: `
        @keyframes pulse {
          0% { transform: scale(1); opacity: 0.8; }
          50% { transform: scale(1.2); opacity: 0.4; }
          100% { transform: scale(1); opacity: 0.8; }
        }
      ` }} />
    </div>
  );
};
