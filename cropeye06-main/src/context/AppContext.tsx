import React, {
  createContext,
  useCallback,
  useContext,
  useRef,
  useState,
} from "react";
import { clearAllCache, getCache, setCache } from "../components/utils/cache";

interface GlobalCache {
  [key: string]: any;
}

interface ApiDataStore {
  growthData?: { [plotName: string]: any };
  waterUptakeData?: { [plotName: string]: any };
  soilMoistureData?: { [plotName: string]: any };
  pestData?: { [plotName: string]: any };
  brixData?: { [plotName: string]: any };
  canopyVigourData?: { [plotName: string]: any };
  brixQualityData?: { [plotName: string]: any };
  farmerDashboardData?: { [plotName: string]: any };
  indicesData?: { [plotName: string]: any };
  stressData?: { [plotName: string]: any };
  irrigationData?: { [plotName: string]: any };
  agroStatsData?: { [plotName: string]: any };
  fertilizerData?: { [plotName: string]: any };
  npkData?: { [plotName: string]: any };
  soilAnalysisData?: { [plotName: string]: any };
  etData?: { [plotName: string]: any };
  soilMoistureTrendData?: { [plotName: string]: any };
  brixTimeSeriesData?: { [plotName: string]: any };
  fieldScoreData?: { [plotName: string]: any };
  isLoading?: { [endpoint: string]: boolean };
  isPreloading?: boolean;
  preloadComplete?: boolean;
}

interface AppState {
  weatherData?: any;
  soilAnalysis?: any;
  fieldScore?: any;
  selectedPlotName?: string | null;
  apiData: ApiDataStore;
  [key: string]: any;
}

interface AppContextType {
  appState: AppState;
  setAppState: React.Dispatch<React.SetStateAction<AppState>>;
  globalCache: GlobalCache;
  setGlobalCache: React.Dispatch<React.SetStateAction<GlobalCache>>;
  getCached: (key: string, maxAgeMs?: number) => any;
  setCached: (key: string, data: any) => void;
  selectedPlotName: string | null;
  setSelectedPlotName: (plotName: string | null) => void;
  selectedAnalysisDate: string | null;
  setSelectedAnalysisDate: (date: string | null) => void;
  getApiData: (endpoint: string, plotName: string) => any;
  setApiData: (endpoint: string, plotName: string, data: any) => void;
  isDataLoading: (endpoint: string) => boolean;
  setDataLoading: (endpoint: string, loading: boolean) => void;
  isPreloading: () => boolean;
  setPreloading: (loading: boolean) => void;
  isPreloadComplete: () => boolean;
  setPreloadComplete: (complete: boolean) => void;
  hasApiData: (endpoint: string, plotName: string) => boolean;
  clearApiCache: () => void;
}

const AppContext = createContext<AppContextType | undefined>(undefined);

const createEmptyApiData = (): ApiDataStore => ({
  growthData: {},
  waterUptakeData: {},
  soilMoistureData: {},
  pestData: {},
  brixData: {},
  canopyVigourData: {},
  brixQualityData: {},
  farmerDashboardData: {},
  indicesData: {},
  stressData: {},
  irrigationData: {},
  agroStatsData: {},
  fertilizerData: {},
  npkData: {},
  soilAnalysisData: {},
  etData: {},
  soilMoistureTrendData: {},
  brixTimeSeriesData: {},
  fieldScoreData: {},
  isLoading: {},
  isPreloading: false,
  preloadComplete: false,
});

export const AppProvider: React.FC<{ children: React.ReactNode }> = ({
  children,
}) => {
  const [appState, setAppState] = useState<AppState>(() => {
    const savedPlot = localStorage.getItem("selectedPlot");

    return {
      selectedPlotName: savedPlot || null,
      apiData: createEmptyApiData(),
    };
  });
  const [globalCache, setGlobalCache] = useState<GlobalCache>({});
  const [selectedAnalysisDate, setSelectedAnalysisDate] = useState<string | null>(null);

  // Keep a ref so getCached stays identity-stable. Depending on `globalCache`
  // recreated getCached after every setCached, which re-fired weather/ET
  // effects → setAppState → continuous farmer Map flicker.
  const globalCacheRef = useRef(globalCache);
  globalCacheRef.current = globalCache;

  const getCached = useCallback((key: string, maxAgeMs?: number) => {
    const cache = globalCacheRef.current;
    if (Object.prototype.hasOwnProperty.call(cache, key)) {
      return cache[key];
    }
    return getCache(key, maxAgeMs);
  }, []);

  const setCached = useCallback((key: string, data: any) => {
    setGlobalCache((prev) => {
      if (prev[key] === data) return prev;
      return { ...prev, [key]: data };
    });
    setCache(key, data);
  }, []);

  const setSelectedPlotName = useCallback((plotName: string | null) => {
    setAppState((prev) => ({ ...prev, selectedPlotName: plotName }));
    if (plotName) {
      localStorage.setItem("selectedPlot", plotName);
    } else {
      localStorage.removeItem("selectedPlot");
    }
  }, []);

  const apiDataRef = useRef(appState.apiData);
  apiDataRef.current = appState.apiData;

  const getApiData = useCallback((endpoint: string, plotName: string) => {
    const endpointMap: { [key: string]: keyof ApiDataStore } = {
      growth: "growthData",
      waterUptake: "waterUptakeData",
      soilMoisture: "soilMoistureData",
      pest: "pestData",
      brix: "brixData",
      canopyVigour: "canopyVigourData",
      brixQuality: "brixQualityData",
      farmerDashboard: "farmerDashboardData",
      indices: "indicesData",
      stress: "stressData",
      irrigation: "irrigationData",
      agroStats: "agroStatsData",
      npk: "npkData",
      soilAnalysis: "soilAnalysisData",
      et: "etData",
      soilMoistureTrend: "soilMoistureTrendData",
      brixTimeSeries: "brixTimeSeriesData",
      fieldScore: "fieldScoreData",
    };

    const dataKey = endpointMap[endpoint];
    if (!dataKey) return null;

    return apiDataRef.current[dataKey]?.[plotName] || null;
  }, []);

  const setApiData = useCallback((endpoint: string, plotName: string, data: any) => {
    const endpointMap: { [key: string]: keyof ApiDataStore } = {
      growth: "growthData",
      waterUptake: "waterUptakeData",
      soilMoisture: "soilMoistureData",
      pest: "pestData",
      brix: "brixData",
      canopyVigour: "canopyVigourData",
      brixQuality: "brixQualityData",
      farmerDashboard: "farmerDashboardData",
      indices: "indicesData",
      stress: "stressData",
      irrigation: "irrigationData",
      agroStats: "agroStatsData",
      npk: "npkData",
      soilAnalysis: "soilAnalysisData",
      et: "etData",
      soilMoistureTrend: "soilMoistureTrendData",
      brixTimeSeries: "brixTimeSeriesData",
      fieldScore: "fieldScoreData",
    };

    const dataKey = endpointMap[endpoint];
    if (!dataKey) return;

    setAppState((prev) => {
      if (prev.apiData[dataKey]?.[plotName] === data) return prev;
      return {
        ...prev,
        apiData: {
          ...prev.apiData,
          [dataKey]: {
            ...prev.apiData[dataKey],
            [plotName]: data,
          },
        },
      };
    });
  }, []);

  const isDataLoading = useCallback((endpoint: string) => {
    return apiDataRef.current.isLoading?.[endpoint] || false;
  }, []);

  const setDataLoading = useCallback((endpoint: string, loading: boolean) => {
    setAppState((prev) => {
      if (!!prev.apiData.isLoading?.[endpoint] === !!loading) return prev;
      return {
        ...prev,
        apiData: {
          ...prev.apiData,
          isLoading: {
            ...prev.apiData.isLoading,
            [endpoint]: loading,
          },
        },
      };
    });
  }, []);

  const isPreloadingFlagRef = useRef(false);
  const isPreloadCompleteFlagRef = useRef(false);
  isPreloadingFlagRef.current = !!appState.apiData.isPreloading;
  isPreloadCompleteFlagRef.current = !!appState.apiData.preloadComplete;

  // Stable identities — App.tsx listed these in effect deps; recreating them
  // after every preload flag flip re-triggered farmer data preload.
  const isPreloading = useCallback(
    () => isPreloadingFlagRef.current,
    [],
  );

  const setPreloading = useCallback((loading: boolean) => {
    setAppState((prev) => {
      if (!!prev.apiData.isPreloading === !!loading) return prev;
      return {
        ...prev,
        apiData: {
          ...prev.apiData,
          isPreloading: loading,
        },
      };
    });
  }, []);

  const isPreloadComplete = useCallback(
    () => isPreloadCompleteFlagRef.current,
    [],
  );

  const setPreloadComplete = useCallback((complete: boolean) => {
    setAppState((prev) => {
      if (!!prev.apiData.preloadComplete === !!complete) return prev;
      return {
        ...prev,
        apiData: {
          ...prev.apiData,
          preloadComplete: complete,
        },
      };
    });
  }, []);

  const hasApiData = useCallback(
    (endpoint: string, plotName: string) => {
      const data = getApiData(endpoint, plotName);
      return data !== null && data !== undefined;
    },
    [getApiData],
  );

  const clearApiCache = useCallback(() => {
    setGlobalCache({});
    clearAllCache();
    setAppState((prev) => ({
      ...prev,
      apiData: createEmptyApiData(),
    }));
    console.log("API cache cleared");
  }, []);

  return (
    <AppContext.Provider
      value={{
        appState,
        setAppState,
        globalCache,
        setGlobalCache,
        getCached,
        setCached,
        selectedPlotName: appState.selectedPlotName || null,
        setSelectedPlotName,
        selectedAnalysisDate,
        setSelectedAnalysisDate,
        getApiData,
        setApiData,
        isDataLoading,
        setDataLoading,
        isPreloading,
        setPreloading,
        isPreloadComplete,
        setPreloadComplete,
        hasApiData,
        clearApiCache,
      }}
    >
      {children}
    </AppContext.Provider>
  );
};

export const useAppContext = () => {
  const context = useContext(AppContext);
  if (!context) {
    throw new Error("useAppContext must be used within an AppProvider");
  }
  return context;
};
