import { useCallback, useEffect, useState } from 'react';
import { AddAnswerKeyModal } from './components/AddAnswerKeyModal';
import { AddTestFlow } from './components/AddTestFlow';
import { HistoryScreen } from './components/HistoryScreen';
import { HomeScreen } from './components/HomeScreen';
import { InstallAppPage } from './components/InstallAppPage';
import { OfflineIndicator } from './components/OfflineIndicator';
import { OwnerAuthModal } from './components/OwnerAuthModal';
import { OwnerPanel } from './components/OwnerPanel';
import { ResultScreen } from './components/ResultScreen';
import { TestScreen } from './components/TestScreen';
import type {
  HistoryRow,
  OptionLetter,
  SubmissionResult,
  SubjectId,
  TestDetailPublic,
  TestSummary,
} from './types';
import {
  apiJson,
  getDeviceId,
  loadCachedTests,
  saveCachedTests,
} from './utils/client';

type ViewState =
  | { name: 'home' }
  | { name: 'install' }
  | { name: 'history' }
  | { name: 'owner' }
  | { name: 'add-test' }
  | { name: 'test'; test: TestDetailPublic }
  | { name: 'result'; result: SubmissionResult };

interface PendingKeyAction {
  testId: string;
  subject: SubjectId;
  testName: string;
  returnToResultSubmissionId?: string;
}

export default function App() {
  const [deviceId] = useState(() => getDeviceId());

  // Instant Home rendering from cache (zero loading screen!)
  const [tests, setTests] = useState<TestSummary[]>(() => loadCachedTests());
  const [testsError, setTestsError] = useState<string | null>(null);

  const [view, setView] = useState<ViewState>({ name: 'home' });

  // Owner Bearer token held strictly in React memory (never localStorage)
  const [ownerToken, setOwnerToken] = useState<string | null>(null);
  const [authModalOpen, setAuthModalOpen] = useState(false);
  const [authPurpose, setAuthPurpose] = useState<'owner-panel' | 'add-key'>('owner-panel');

  const [pendingKeyAction, setPendingKeyAction] = useState<PendingKeyAction | null>(null);
  const [answerKeyModal, setAnswerKeyModal] = useState<PendingKeyAction | null>(null);

  const [historyRows, setHistoryRows] = useState<HistoryRow[]>([]);
  const [historyLoading, setHistoryLoading] = useState(false);
  const [historyError, setHistoryError] = useState<string | null>(null);

  const [toast, setToast] = useState<string | null>(null);

  const showToast = useCallback((msg: string) => {
    setToast(msg);
    window.setTimeout(() => {
      setToast((prev) => (prev === msg ? null : prev));
    }, 3500);
  }, []);

  const refreshTests = useCallback(async () => {
    try {
      const res = await apiJson<{ tests: TestSummary[] }>('/api/tests');
      const list = Array.isArray(res?.tests) ? res.tests : [];
      setTests(list);
      saveCachedTests(list);
      setTestsError(null);
    } catch (err) {
      setTestsError(
        err instanceof Error ? err.message : 'Test list नहीं आ पाई। दोबारा कोशिश करें।'
      );
    }
  }, []);

  const refreshHistory = useCallback(async () => {
    setHistoryLoading(true);
    setHistoryError(null);
    try {
      const res = await apiJson<{ history: HistoryRow[] }>(
        `/api/history?deviceId=${encodeURIComponent(deviceId)}`
      );
      setHistoryRows(Array.isArray(res?.history) ? res.history : []);
    } catch (err) {
      setHistoryError(err instanceof Error ? err.message : 'History नहीं खुल पाई।');
    } finally {
      setHistoryLoading(false);
    }
  }, [deviceId]);

  useEffect(() => {
    refreshTests();
    const params = new URLSearchParams(window.location.search);
    if (window.location.pathname === '/install' || params.get('install') === '1') {
      setView({ name: 'install' });
      return;
    }
    if (params.get('mode') === 'owner') {
      setAuthPurpose('owner-panel');
      setAuthModalOpen(true);
    }
  }, [refreshTests]);

  useEffect(() => {
    const onFocusOrVisible = () => {
      if (document.visibilityState === 'visible') {
        refreshTests();
      }
    };
    window.addEventListener('focus', onFocusOrVisible);
    document.addEventListener('visibilitychange', onFocusOrVisible);
    const interval = window.setInterval(() => {
      if (view.name === 'home' && document.visibilityState === 'visible') {
        refreshTests();
      }
    }, 30000);
    return () => {
      window.removeEventListener('focus', onFocusOrVisible);
      document.removeEventListener('visibilitychange', onFocusOrVisible);
      window.clearInterval(interval);
    };
  }, [refreshTests, view.name]);

  const handleOpenHistory = () => {
    setView({ name: 'history' });
    refreshHistory();
  };

  const handleOpenOwnerSetting = () => {
    if (ownerToken) {
      setView({ name: 'owner' });
    } else {
      setAuthPurpose('owner-panel');
      setAuthModalOpen(true);
    }
  };

  const handleSecretTitleTap = () => {
    if (ownerToken) {
      setView({ name: 'owner' });
    } else {
      setAuthPurpose('owner-panel');
      setAuthModalOpen(true);
    }
  };

  const handleStartTest = async (summary: TestSummary) => {
    try {
      const detail = await apiJson<TestDetailPublic>(
        `/api/tests/${encodeURIComponent(summary.id)}?deviceId=${encodeURIComponent(deviceId)}`
      );
      if (detail.alreadySubmitted && detail.existingSubmissionId) {
        const res = await apiJson<{ result: SubmissionResult }>(
          `/api/submissions/${encodeURIComponent(detail.existingSubmissionId)}?deviceId=${encodeURIComponent(deviceId)}`
        );
        setView({ name: 'result', result: res.result });
        return;
      }
      setView({ name: 'test', test: detail });
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Test खुल नहीं पाया। दोबारा कोशिश करें।');
    }
  };

  const handleSubmitTest = async (
    testId: string,
    responses: Record<string, OptionLetter>,
    autoSubmitted: boolean
  ) => {
    const res = await apiJson<{ result: SubmissionResult }>(
      `/api/tests/${encodeURIComponent(testId)}/submit`,
      {
        method: 'POST',
        body: JSON.stringify({ deviceId, responses, autoSubmitted }),
      }
    );
    setView({ name: 'result', result: res.result });
    refreshHistory();
  };

  const handleOpenResult = async (submissionId: string) => {
    try {
      const res = await apiJson<{ result: SubmissionResult }>(
        `/api/submissions/${encodeURIComponent(submissionId)}?deviceId=${encodeURIComponent(deviceId)}`
      );
      setView({ name: 'result', result: res.result });
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Result खुल नहीं पाया।');
    }
  };

  const handleRequestAddAnswerKey = (
    testId: string,
    subject: SubjectId,
    testName: string,
    returnToResultSubmissionId?: string
  ) => {
    const action: PendingKeyAction = { testId, subject, testName, returnToResultSubmissionId };
    if (ownerToken) {
      setAnswerKeyModal(action);
    } else {
      setPendingKeyAction(action);
      setAuthPurpose('add-key');
      setAuthModalOpen(true);
    }
  };

  const handleAuthenticated = (token: string) => {
    setOwnerToken(token);
    setAuthModalOpen(false);
    if (authPurpose === 'add-key' && pendingKeyAction) {
      setAnswerKeyModal(pendingKeyAction);
      setPendingKeyAction(null);
    } else {
      setView({ name: 'owner' });
    }
  };

  const handleLogoutOwner = async () => {
    const tok = ownerToken;
    setOwnerToken(null);
    setView({ name: 'home' });
    if (tok) {
      try {
        await apiJson('/api/owner/logout', { method: 'POST' }, tok);
      } catch {
        // ignore
      }
    }
  };

  return (
    <>
      {view.name === 'home' && (
        <HomeScreen
          tests={tests}
          loadError={testsError}
          onRetryLoad={refreshTests}
          onOpenHistory={handleOpenHistory}
          onOpenOwnerSetting={handleOpenOwnerSetting}
          onSecretTitleTap={handleSecretTitleTap}
          onStartTest={handleStartTest}
          isOwnerMode={Boolean(ownerToken)}
        />
      )}

      {view.name === 'install' && (
        <InstallAppPage
          onBackHome={() => {
            if (window.location.pathname === '/install' || window.location.search.includes('install=1')) {
              window.history.replaceState({}, '', '/');
            }
            setView({ name: 'home' });
          }}
        />
      )}

      {view.name === 'history' && (
        <HistoryScreen
          rows={historyRows}
          loading={historyLoading}
          error={historyError}
          onRetry={refreshHistory}
          onBack={() => setView({ name: 'home' })}
          onOpenResult={handleOpenResult}
        />
      )}

      {view.name === 'owner' && ownerToken && (
        <OwnerPanel
          tests={tests}
          ownerToken={ownerToken}
          onBack={() => setView({ name: 'home' })}
          onAddNewTest={() => setView({ name: 'add-test' })}
          onAddAnswerKey={(t) => handleRequestAddAnswerKey(t.id, t.subject, t.testName)}
          onLogoutOwner={handleLogoutOwner}
          onServerUrlChanged={() => {
            setOwnerToken(null);
            setView({ name: 'home' });
            refreshTests();
          }}
        />
      )}

      {view.name === 'add-test' && ownerToken && (
        <AddTestFlow
          ownerToken={ownerToken}
          onBack={() => setView({ name: 'owner' })}
          onTestPublished={(newTest) => {
            const updated = [newTest, ...tests];
            setTests(updated);
            saveCachedTests(updated);
            setView({ name: 'home' });
            showToast('नया Live Test तैयार हो गया!');
          }}
        />
      )}

      {view.name === 'test' && (
        <TestScreen
          test={view.test}
          onBack={() => setView({ name: 'home' })}
          onSubmit={(responses, autoSubmitted) =>
            handleSubmitTest(view.test.id, responses, autoSubmitted)
          }
        />
      )}

      {view.name === 'result' && (
        <ResultScreen
          result={view.result}
          deviceId={deviceId}
          onBackHome={() => setView({ name: 'home' })}
          onOpenHistory={handleOpenHistory}
          onUpdateResult={(next) => setView({ name: 'result', result: next })}
          onRequestAddAnswerKey={(testId, subject, testName) =>
            handleRequestAddAnswerKey(testId, subject, testName, view.result.submissionId)
          }
        />
      )}

      {authModalOpen && (
        <OwnerAuthModal
          onClose={() => {
            setAuthModalOpen(false);
            setPendingKeyAction(null);
          }}
          onAuthenticated={handleAuthenticated}
          onServerUrlSaved={refreshTests}
        />
      )}

      {answerKeyModal && ownerToken && (
        <AddAnswerKeyModal
          testId={answerKeyModal.testId}
          subject={answerKeyModal.subject}
          testName={answerKeyModal.testName}
          ownerToken={ownerToken}
          onClose={() => setAnswerKeyModal(null)}
          onSaved={async (msg) => {
            const returnSubId = answerKeyModal.returnToResultSubmissionId;
            setAnswerKeyModal(null);
            showToast(msg);
            await refreshTests();
            if (returnSubId) {
              await handleOpenResult(returnSubId);
            }
          }}
        />
      )}

      {toast && (
        <div
          className="fixed top-4 left-1/2 -translate-x-1/2 z-[60] max-w-[90vw] px-4 py-2.5 rounded-xl bg-[#3a2013] border border-[#f97316] text-[#fff3e8] text-xs sm:text-sm font-semibold shadow-xl text-center"
          role="status"
        >
          {toast}
        </div>
      )}

      <OfflineIndicator />
    </>
  );
}
