import React, { Suspense, lazy, useCallback, useEffect, useState } from 'react';
import {
  clearStoredSession,
  extractErrorMessage,
  getStoredSession,
  loyaltyApi,
  setStoredSession,
  setUnauthorizedHandler,
} from './services/api';
import Sidebar from './components/Sidebar';
import Header from './components/Header';
import AuthPage from './pages/AuthPage';
import LandingPage from './pages/LandingPage';
import OverviewPage from './pages/OverviewPage';
import CustomersPage from './pages/CustomersPage';
import PredictionsPage from './pages/PredictionsPage';
import ExplainableAIPage from './pages/ExplainableAIPage';
import RetentionCenterPage from './pages/RetentionCenterPage';
import AnalyticsPage from './pages/AnalyticsPage';
import SettingsPage from './pages/SettingsPage';

const ChurnIntelligencePage = lazy(() => import('./pages/ChurnIntelligencePage'));
const SimulatorPage = lazy(() => import('./pages/SimulatorPage'));
const CopilotPage = lazy(() => import('./pages/CopilotPage'));
const Customer360Page = lazy(() => import('./pages/Customer360Page'));
const CampaignsPage = lazy(() => import('./pages/CampaignsPage'));

const PROTECTED_TABS = new Set([
  'overview',
  'intelligence',
  'simulator',
  'copilot',
  'campaigns',
  'customer360',
  'customers',
  'predictions',
  'xai',
  'retention',
  'analytics',
  'settings',
]);

const PUBLIC_PAGES = new Set(['home', 'about', 'features', 'pricing', 'contact']);
const AUTH_MODES = new Set(['login', 'register', 'forgot']);

function getInitialRoute() {
  const rawHash = window.location.hash.replace(/^#\/?/, '').trim();
  if (rawHash.startsWith('customer360/')) {
    const cid = decodeURIComponent(rawHash.slice('customer360/'.length)).trim();
    return { publicView: 'auth', authMode: 'login', tab: 'customer360', customer360Id: cid || null };
  }
  const hash = rawHash === '' || rawHash === 'landing' ? 'home' : rawHash;
  if (PUBLIC_PAGES.has(hash)) return { publicView: hash, authMode: 'login', tab: 'overview', customer360Id: null };
  if (AUTH_MODES.has(hash)) return { publicView: 'auth', authMode: hash, tab: 'overview', customer360Id: null };
  if (PROTECTED_TABS.has(hash)) return { publicView: 'auth', authMode: 'login', tab: hash, customer360Id: null };
  return { publicView: 'home', authMode: 'login', tab: 'overview', customer360Id: null };
}

export default function App() {
  const initialRoute = getInitialRoute();
  const [user, setUser] = useState(null);
  const [authChecking, setAuthChecking] = useState(true);
  const [publicView, setPublicView] = useState(initialRoute.publicView);
  const [authMode, setAuthMode] = useState(initialRoute.authMode);

  const [activeTab, setActiveTab] = useState(initialRoute.tab);
  const [customer360Id, setCustomer360Id] = useState(initialRoute.customer360Id);
  const [simulatorCustomerId, setSimulatorCustomerId] = useState(null);
  const [copilotInitialQuestion, setCopilotInitialQuestion] = useState('');
  const [campaignPrefillStrategy, setCampaignPrefillStrategy] = useState('');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [globalSearch, setGlobalSearch] = useState('');

  const [systemHealth, setSystemHealth] = useState(null);
  const [modelInfo, setModelInfo] = useState(null);
  const [overview, setOverview] = useState(null);
  const [recentPredictions, setRecentPredictions] = useState([]);
  const [retentionSummary, setRetentionSummary] = useState(null);
  const [loading, setLoading] = useState(false);
  const [globalError, setGlobalError] = useState('');

  const [prefillCustomer, setPrefillCustomer] = useState(null);
  const [latestAnalysis, setLatestAnalysis] = useState(null);

  const syncHash = useCallback((nextHash) => {
    if (window.location.hash !== `#/${nextHash}`) {
      window.location.hash = `#/${nextHash}`;
    }
  }, []);

  const clearAuthState = useCallback(() => {
    clearStoredSession();
    setUser(null);
    setOverview(null);
    setModelInfo(null);
    setRecentPredictions([]);
    setRetentionSummary(null);
    setLatestAnalysis(null);
    setPrefillCustomer(null);
    setPublicView('auth');
    setAuthMode('login');
    syncHash('login');
  }, [syncHash]);

  useEffect(() => {
    setUnauthorizedHandler(() => {
      clearAuthState();
    });
    return () => setUnauthorizedHandler(null);
  }, [clearAuthState]);

  // Verify backend health publicly and validate stored session for protected routes
  useEffect(() => {
    let active = true;

    loyaltyApi
      .getHealth()
      .then((h) => {
        if (active) setSystemHealth(h);
      })
      .catch(() => {
        // handled when loading authenticated dashboard
      });

    const session = getStoredSession();
    if (!session?.token) {
      if (active) {
        setAuthChecking(false);
        syncHash(publicView === 'auth' ? authMode : publicView);
      }
      return;
    }

    loyaltyApi
      .getMe()
      .then((me) => {
        if (!active) return;
        setUser(me);
        setStoredSession({ token: session.token, user: me }, Boolean(session.rememberMe));
        syncHash(activeTab);
      })
      .catch(() => {
        if (!active) return;
        clearAuthState();
      })
      .finally(() => {
        if (active) setAuthChecking(false);
      });

    return () => {
      active = false;
    };
  }, []);

  // Listen to browser hash changes to enforce protected route guard
  useEffect(() => {
    const onHashChange = () => {
      const rawHash = window.location.hash.replace(/^#\/?/, '').trim();
      const normalized = rawHash === '' || rawHash === 'landing' ? 'home' : rawHash;
      if (!user) {
        if (PUBLIC_PAGES.has(normalized)) {
          setPublicView(normalized);
        } else if (AUTH_MODES.has(normalized)) {
          setPublicView('auth');
          setAuthMode(normalized);
        } else {
          setPublicView('auth');
          setAuthMode('login');
          syncHash('login');
        }
        return;
      }

      if (rawHash.startsWith('customer360/')) {
        const cid = decodeURIComponent(rawHash.slice('customer360/'.length)).trim();
        setCustomer360Id(cid || null);
        setActiveTab('customer360');
      } else if (PROTECTED_TABS.has(rawHash)) {
        setActiveTab(rawHash);
      } else {
        setActiveTab('overview');
        syncHash('overview');
      }
    };

    window.addEventListener('hashchange', onHashChange);
    return () => window.removeEventListener('hashchange', onHashChange);
  }, [user, syncHash]);

  const refreshGlobalData = useCallback(async () => {
    if (!user) return;
    setLoading(true);
    setGlobalError('');
    try {
      const [healthRes, infoRes, overviewRes, predsRes, retSummaryRes] = await Promise.all([
        loyaltyApi.getHealth(),
        loyaltyApi.getModelInfo(),
        loyaltyApi.getOverview(),
        loyaltyApi.getRecentPredictions(12),
        loyaltyApi.getRetentionSummary(),
      ]);
      setSystemHealth(healthRes);
      setModelInfo(infoRes);
      setOverview(overviewRes);
      setRecentPredictions(predsRes);
      setRetentionSummary(retSummaryRes);
    } catch (err) {
      setGlobalError(extractErrorMessage(err));
    } finally {
      setLoading(false);
    }
  }, [user]);

  useEffect(() => {
    if (user) {
      refreshGlobalData();
    }
  }, [user, refreshGlobalData]);

  const handleAuthSuccess = (authPayload, rememberMe) => {
    setStoredSession(
      { token: authPayload.access_token, user: authPayload.user },
      rememberMe,
    );
    setUser(authPayload.user);
    const nextTab = PROTECTED_TABS.has(activeTab) ? activeTab : 'overview';
    setActiveTab(nextTab);
    syncHash(nextTab);
  };

  const handleLogout = async () => {
    try {
      await loyaltyApi.logout();
    } catch {
      // ignore network error on logout; clear client session regardless
    }
    clearAuthState();
  };

  const navigateTab = (tabId) => {
    if (!user) {
      setPublicView('auth');
      setAuthMode('login');
      syncHash('login');
      return;
    }
    const target = PROTECTED_TABS.has(tabId) ? tabId : 'overview';
    setActiveTab(target);
    syncHash(target);
  };

  const openCustomer360 = (customerId) => {
    if (!customerId) return;
    if (!user) {
      setPublicView('auth');
      setAuthMode('login');
      syncHash('login');
      return;
    }
    setCustomer360Id(customerId);
    setActiveTab('customer360');
    syncHash(`customer360/${encodeURIComponent(customerId)}`);
  };

  const openSimulatorForCustomer = (customerId) => {
    setSimulatorCustomerId(customerId);
    navigateTab('simulator');
  };

  const openCopilotForCustomer = (customerId, customerName) => {
    setCopilotInitialQuestion(`Why is ${customerName} (${customerId}) at risk?`);
    navigateTab('copilot');
  };

  const openCampaignsFromAction = (action) => {
    setCampaignPrefillStrategy(action?.strategy_code || '');
    navigateTab('campaigns');
  };

  const handleAnalyzeCustomerFromDirectory = (customer) => {
    setPrefillCustomer(customer);
    navigateTab('predictions');
  };

  const handleInspectPrediction = (prediction) => {
    setLatestAnalysis(prediction);
    navigateTab('xai');
  };

  if (authChecking) {
    return (
      <div
        style={{
          minHeight: '100vh',
          display: 'grid',
          placeItems: 'center',
          color: 'var(--text-secondary)',
          fontSize: '0.95rem',
        }}
      >
        Verifying LOYALTYIQ session...
      </div>
    );
  }

  if (!user) {
    if (publicView !== 'auth') {
      return (
        <LandingPage
          activePage={PUBLIC_PAGES.has(publicView) ? publicView : 'home'}
          onNavigatePage={(pageId) => {
            const target = PUBLIC_PAGES.has(pageId) ? pageId : 'home';
            setPublicView(target);
            syncHash(target);
          }}
          onNavigateAuth={(nextMode) => {
            const targetMode = AUTH_MODES.has(nextMode) ? nextMode : 'login';
            setPublicView('auth');
            setAuthMode(targetMode);
            syncHash(targetMode);
          }}
          systemHealth={systemHealth}
        />
      );
    }

    return (
      <AuthPage
        mode={authMode}
        onModeChange={(nextMode) => {
          setAuthMode(nextMode);
          syncHash(nextMode);
        }}
        onBackToHome={() => {
          setPublicView('home');
          syncHash('home');
        }}
        onAuthSuccess={handleAuthSuccess}
        systemHealth={systemHealth}
      />
    );
  }

  return (
    <div className="app-shell">
      <Sidebar
        activeTab={activeTab}
        onSelectTab={navigateTab}
        pendingCount={retentionSummary?.pending_actions || 0}
        mobileOpen={mobileMenuOpen}
        onCloseMobile={() => setMobileMenuOpen(false)}
        onLogout={handleLogout}
      />

      <div className="main-column">
        <Header
          activeTab={activeTab}
          searchQuery={globalSearch}
          onSearchChange={setGlobalSearch}
          onSearchSubmit={() => navigateTab('customers')}
          systemHealth={systemHealth}
          pendingActionsCount={retentionSummary?.pending_actions || 0}
          recentActivities={retentionSummary?.recent_activities || []}
          user={user}
          onToggleMobileMenu={() => setMobileMenuOpen((prev) => !prev)}
          onNavigateRetention={() => navigateTab('retention')}
          onNavigateSettings={() => navigateTab('settings')}
          onLogout={handleLogout}
        />

        <main className="page-content">
          {globalError && (
            <div className="error-banner">
              <span>Backend connection issue: {globalError}</span>
              <button className="btn btn-secondary btn-sm" onClick={refreshGlobalData}>
                Retry
              </button>
            </div>
          )}

          {activeTab === 'overview' && (
            <OverviewPage
              overview={overview}
              recentPredictions={recentPredictions}
              recentActivities={retentionSummary?.recent_activities || []}
              loading={loading}
              onNavigate={navigateTab}
              onInspectPrediction={handleInspectPrediction}
            />
          )}

          <Suspense
            fallback={
              <div className="panel" style={{ padding: 28 }}>
                <div className="skeleton-line" style={{ width: '32%', height: 20, marginBottom: 14 }} />
                <div className="skeleton-line" style={{ width: '78%', marginBottom: 10 }} />
                <div className="skeleton-line" style={{ width: '64%' }} />
              </div>
            }
          >
            {activeTab === 'intelligence' && (
              <ChurnIntelligencePage
                onOpenRetentionCenter={() => navigateTab('retention')}
                onOpenCustomer360={openCustomer360}
              />
            )}

            {activeTab === 'simulator' && <SimulatorPage initialCustomerId={simulatorCustomerId} />}

            {activeTab === 'copilot' && <CopilotPage initialQuestion={copilotInitialQuestion} />}

            {activeTab === 'campaigns' && (
              <CampaignsPage
                initialStrategyCode={campaignPrefillStrategy}
                onOpenCustomer360={openCustomer360}
              />
            )}

            {activeTab === 'customer360' && (
              <Customer360Page
                customerId={customer360Id}
                onBack={() => navigateTab('intelligence')}
                onOpenSimulator={openSimulatorForCustomer}
                onOpenRetentionCenter={() => navigateTab('retention')}
                onOpenExplainableAI={() => navigateTab('xai')}
                onAskCopilot={openCopilotForCustomer}
              />
            )}
          </Suspense>

          {activeTab === 'customers' && (
            <CustomersPage
              globalSearch={globalSearch}
              onAnalyzeInWorkbench={handleAnalyzeCustomerFromDirectory}
              onOpenCustomer360={openCustomer360}
              onDataChanged={refreshGlobalData}
            />
          )}

          {activeTab === 'predictions' && (
            <PredictionsPage
              prefillCustomer={prefillCustomer}
              latestAnalysis={latestAnalysis}
              onAnalysisResult={(res) => {
                setLatestAnalysis(res);
                refreshGlobalData();
              }}
              onSavedRecommendation={refreshGlobalData}
              onOpenExplainableAI={() => navigateTab('xai')}
              onOpenRetentionCenter={() => navigateTab('retention')}
            />
          )}

          {activeTab === 'xai' && (
            <ExplainableAIPage
              activeAnalysis={latestAnalysis}
              recentPredictions={recentPredictions}
              modelInfo={modelInfo}
            />
          )}

          {activeTab === 'retention' && (
            <RetentionCenterPage
              reviewerName={user.full_name}
              reviewerRole={user.role}
              onOpenCustomer360={openCustomer360}
              onOpenCampaigns={openCampaignsFromAction}
              onDataChanged={refreshGlobalData}
            />
          )}

          {activeTab === 'analytics' && <AnalyticsPage />}

          {activeTab === 'settings' && (
            <SettingsPage
              systemHealth={systemHealth}
              modelInfo={modelInfo}
              user={user}
              onRefreshHealth={refreshGlobalData}
              onLogout={handleLogout}
            />
          )}
        </main>
      </div>
    </div>
  );
}
