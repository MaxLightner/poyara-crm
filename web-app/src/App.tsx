import { useEffect, useState } from 'react';
import { BarChart3, MapPin, Users } from 'lucide-react';
import { CallContextOverlay } from './components/CallContextOverlay';
import { ContactProfileModal } from './components/ContactProfileModal';
import { ContactsDirectory } from './components/ContactsDirectory';
import { FollowUpsAndReports } from './components/FollowUpsAndReports';
import { MapExplorer } from './components/MapExplorer';
import { OfflineIndicator, PWAInstallButton } from './components/PWAInstallBanner';
import { QuickCapturePanel } from './components/QuickCapturePanel';
import { TeamVoiceBar } from './components/TeamVoiceBar';
import { useAndroidNativeSync } from './hooks/useAndroidBridge';
import { useCrmSync } from './hooks/useCrmSync';
import type { Contact } from './types/crm';

type AppTab = 'directory' | 'capture' | 'map' | 'followups';

export default function App() {
  const {
    state,
    loading,
    analytics,
    profile,
    updateProfile,
    refreshState,
    wsConnected,
    inVoiceRoom,
    isMuted,
    voiceError,
    remoteStreams,
    joinVoiceRoom,
    leaveVoiceRoom,
    toggleMute,
    pinContactInVoiceRoom,
  } = useCrmSync();

  const [activeTab, setActiveTab] = useState<AppTab>('directory');
  const [activeNotebookId, setActiveNotebookId] = useState<string>('all');
  const [activeProjectId, setActiveProjectId] = useState<string>('all');
  const [selectedContactId, setSelectedContactId] = useState<string | null>(null);
  const [callingContactId, setCallingContactId] = useState<string | null>(null);
  const [sharedText, setSharedText] = useState<string>('');
  const [pendingCallPhone, setPendingCallPhone] = useState<string>('');
  const [mapFocusLocation, setMapFocusLocation] = useState<{
    lat: number;
    lon: number;
    label?: string;
  } | null>(null);

  // Sync contacts silently to native Android SQLite backend when running inside single-icon shell
  useAndroidNativeSync(state.contacts);

  // Handle Web Share Target (?share=1&text=...) & Android Caller Card deep-link (?call_phone=...)
  useEffect(() => {
    const params = new URLSearchParams(window.location.search || window.location.hash.replace(/^#/, ''));
    const shared = [params.get('title'), params.get('text'), params.get('url')]
      .filter(Boolean)
      .join(' ')
      .trim();
    const callPhone = params.get('call_phone')?.trim() || '';

    if (callPhone) {
      setPendingCallPhone(callPhone);
      window.history.replaceState({}, '', '/');
    } else if (shared || params.get('share') === '1') {
      if (shared) setSharedText(shared);
      setActiveTab('capture');
      window.history.replaceState({}, '', '/');
    }
  }, []);

  useEffect(() => {
    if (!pendingCallPhone || state.contacts.length === 0) return;
    const tail = pendingCallPhone.replace(/[^\d]/g, '').slice(-10);
    const match = state.contacts.find(
      (c) => c.phone.replace(/[^\d]/g, '').endsWith(tail) && tail.length >= 7
    );
    if (match) {
      setCallingContactId(match.id);
      setPendingCallPhone('');
    }
  }, [pendingCallPhone, state.contacts]);

  const selectedContact = state.contacts.find((c) => c.id === selectedContactId) || null;
  const callingContact = state.contacts.find((c) => c.id === callingContactId) || null;
  const pendingFollowUpsCount = state.followUps.filter((f) => f.status !== 'done').length;

  const visibleContacts = state.contacts.filter((c) => {
    const nb = state.notebooks.find((n) => n.id === c.notebookId);
    return !nb?.isPrivate || nb.ownerEmail === profile.email;
  });

  const handleOpenContact = (contact: Contact) => setSelectedContactId(contact.id);
  const handleStartCall = (contact: Contact) => setCallingContactId(contact.id);
  const handleShowOnMap = (contact: Contact) => {
    if (typeof contact.latitude === 'number' && typeof contact.longitude === 'number') {
      setMapFocusLocation({
        lat: contact.latitude,
        lon: contact.longitude,
        label: contact.address || contact.companyName || contact.name || 'موقعیت مخاطب',
      });
    } else {
      setMapFocusLocation(null);
    }
    setActiveTab('map');
  };

  return (
    <div dir="rtl" className="min-h-screen bg-[#F4F7F8] text-[#1C3038] pb-20">
      <OfflineIndicator />

      {/* Always-accessible Top Bar with 1-tap Team Voice Call + Settings */}
      <TeamVoiceBar
        profile={profile}
        onUpdateProfile={updateProfile}
        members={state.members}
        notebooks={state.notebooks}
        projects={state.projects}
        contacts={visibleContacts}
        wsConnected={wsConnected}
        inVoiceRoom={inVoiceRoom}
        isMuted={isMuted}
        voiceError={voiceError}
        participants={state.voiceRoom.participants}
        pinnedContactId={state.voiceRoom.pinnedContactId}
        remoteStreams={remoteStreams}
        onJoinVoice={joinVoiceRoom}
        onLeaveVoice={leaveVoiceRoom}
        onToggleMute={toggleMute}
        onPinContact={pinContactInVoiceRoom}
        onOpenContact={handleOpenContact}
        onRefresh={() => refreshState()}
      />

      {/* PWA Install Prompt (shown subtly when installable) */}
      <div className="mx-auto flex max-w-4xl justify-end px-3 pt-2">
        <PWAInstallButton />
      </div>

      {/* Main Content */}
      <main className="mx-auto max-w-4xl px-3 pt-2 sm:px-5">
        {loading && state.contacts.length === 0 ? (
          <div className="py-20 text-center text-xs text-[#4F6573]">در حال بارگذاری...</div>
        ) : (
          <>
            {activeTab === 'directory' && (
              <ContactsDirectory
                notebooks={state.notebooks}
                projects={state.projects}
                contacts={state.contacts}
                activeNotebookId={activeNotebookId}
                activeProjectId={activeProjectId}
                onSelectNotebook={setActiveNotebookId}
                onSelectProject={setActiveProjectId}
                onOpenContact={handleOpenContact}
                onStartCall={handleStartCall}
                onShowOnMap={handleShowOnMap}
                onOpenQuickCapture={() => setActiveTab('capture')}
                actorEmail={profile.email}
                actorName={profile.name}
                onRefresh={() => refreshState()}
              />
            )}

            {activeTab === 'capture' && (
              <QuickCapturePanel
                notebooks={state.notebooks}
                projects={state.projects}
                contacts={visibleContacts}
                activeNotebookId={activeNotebookId}
                activeProjectId={activeProjectId}
                actorEmail={profile.email}
                actorName={profile.name}
                initialSharedText={sharedText}
                onClearSharedText={() => setSharedText('')}
                onRefresh={() => refreshState()}
                onBack={() => setActiveTab('directory')}
              />
            )}

            {activeTab === 'map' && (
              <div className="pb-20">
                <MapExplorer
                  contacts={visibleContacts}
                  onOpenContact={handleOpenContact}
                  onStartCall={handleStartCall}
                  focusLocation={mapFocusLocation}
                />
              </div>
            )}

            {activeTab === 'followups' && (
              <div className="pb-20">
                <FollowUpsAndReports
                  followUps={state.followUps}
                  contacts={visibleContacts}
                  analytics={analytics}
                  actorEmail={profile.email}
                  onOpenContact={handleOpenContact}
                  onStartCall={handleStartCall}
                  onRefresh={() => refreshState()}
                />
              </div>
            )}
          </>
        )}
      </main>

      {/* Clean 3-Tab Bottom Navigation Bar */}
      <nav
        aria-label="منوی اصلی"
        className="fixed inset-x-0 bottom-0 z-30 border-t border-[#D7E0DF] bg-white"
      >
        <div className="mx-auto grid max-w-4xl grid-cols-3 py-1.5">
          <button
            type="button"
            onClick={() => setActiveTab('directory')}
            data-testid="nav-directory"
            className={`flex flex-col items-center justify-center gap-0.5 py-1 text-xs font-semibold ${
              activeTab === 'directory' || activeTab === 'capture'
                ? 'text-[#08685F]'
                : 'text-[#4F6573]'
            }`}
          >
            <Users className="h-4 w-4" />
            <span>مخاطبین</span>
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('map')}
            data-testid="nav-map"
            className={`flex flex-col items-center justify-center gap-0.5 py-1 text-xs font-semibold ${
              activeTab === 'map' ? 'text-[#08685F]' : 'text-[#4F6573]'
            }`}
          >
            <MapPin className="h-4 w-4" />
            <span>نقشه</span>
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('followups')}
            data-testid="nav-followups"
            className={`relative flex flex-col items-center justify-center gap-0.5 py-1 text-xs font-semibold ${
              activeTab === 'followups' ? 'text-[#08685F]' : 'text-[#4F6573]'
            }`}
          >
            <BarChart3 className="h-4 w-4" />
            <span>
              پیگیری و آمار{pendingFollowUpsCount > 0 ? ` (${pendingFollowUpsCount})` : ''}
            </span>
          </button>
        </div>
      </nav>

      {/* Modals */}
      {selectedContact && (
        <ContactProfileModal
          contact={selectedContact}
          notebooks={state.notebooks}
          projects={state.projects}
          interactions={state.interactions}
          followUps={state.followUps}
          receipts={state.receipts}
          actorEmail={profile.email}
          actorName={profile.name}
          onClose={() => setSelectedContactId(null)}
          onStartCall={handleStartCall}
          onRefresh={() => refreshState()}
        />
      )}

      {callingContact && (
        <CallContextOverlay
          contact={callingContact}
          interactions={state.interactions}
          followUps={state.followUps}
          receipts={state.receipts}
          memberEmail={profile.email}
          memberName={profile.name}
          onClose={() => setCallingContactId(null)}
          onOpenProfile={handleOpenContact}
          onRefresh={() => refreshState()}
        />
      )}
    </div>
  );
}
