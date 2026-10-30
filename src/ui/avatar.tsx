import { ImageUp, Trash2, UserRound } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { nowIso, setSetting } from '../db/repo';
import { resizeAvatar } from '../lib/image';
import { getClient, useAccount } from './account';
import { useToast } from './components';
import { useData } from './data';
import { Icon } from './icons';

/**
 * The profile photo lives in a private bucket. It is downloaded with the signed-in session and shown as a
 * blob: URL, so the page never loads images from another origin (the CSP's img-src stays 'self' data: blob:).
 */
function useAvatarUrl(path: string | undefined): string | undefined {
  const [url, setUrl] = useState<string>();
  useEffect(() => {
    if (!path) return setUrl(undefined);
    let live = true;
    let made: string | undefined;
    getClient()
      .then((c) => c.storage.from('avatars').download(path))
      .then(({ data }) => {
        if (!live || !data) return;
        made = URL.createObjectURL(data);
        setUrl(made);
      })
      .catch(() => {});
    return () => {
      live = false;
      if (made) URL.revokeObjectURL(made);
    };
  }, [path]);
  return url;
}

export function AvatarControls() {
  const data = useData();
  const account = useAccount();
  const toast = useToast();
  const fileRef = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const profile = data.profile;
  const url = useAvatarUrl(profile?.avatarPath);
  if (!account.configured || !account.user || !profile) return null;
  const uid = account.user.id;

  const upload = async (file: File) => {
    setBusy(true);
    try {
      const blob = await resizeAvatar(file);
      const path = `${uid}/avatar.${blob.type === 'image/webp' ? 'webp' : 'jpg'}`;
      const client = await getClient();
      const { error } = await client.storage.from('avatars').upload(path, blob, { upsert: true, contentType: blob.type, cacheControl: '3600' });
      if (error) throw new Error(error.message);
      if (profile.avatarPath && profile.avatarPath !== path) await client.storage.from('avatars').remove([profile.avatarPath]);
      await setSetting(data.db, 'profile', { ...profile, avatarPath: path, updatedAt: nowIso() });
      toast('Photo updated');
    } catch (e) {
      toast(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  const remove = async () => {
    if (!profile.avatarPath) return;
    setBusy(true);
    try {
      const client = await getClient();
      const { error } = await client.storage.from('avatars').remove([profile.avatarPath]);
      if (error) throw new Error(error.message);
      const { avatarPath: _removed, ...rest } = profile;
      await setSetting(data.db, 'profile', { ...rest, updatedAt: nowIso() });
      toast('Photo removed');
    } catch (e) {
      toast(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="flex flex-wrap items-center gap-3">
      {url ? (
        <img src={url} alt="Your profile photo" width={64} height={64} className="h-16 w-16 rounded-full object-cover" />
      ) : (
        <span className="grid h-16 w-16 place-items-center rounded-full bg-[var(--surface-2)]" aria-hidden="true">
          <Icon icon={UserRound} size={32} className="text-[var(--muted)]" />
        </span>
      )}
      <input
        ref={fileRef}
        type="file"
        accept="image/jpeg,image/png,image/webp"
        className="sr-only"
        tabIndex={-1}
        aria-label="Choose a profile photo"
        onChange={(e) => {
          const f = e.target.files?.[0];
          e.target.value = '';
          if (f) void upload(f);
        }}
      />
      <button type="button" className="btn" disabled={busy} onClick={() => fileRef.current?.click()}>
        <Icon icon={ImageUp} /> {profile.avatarPath ? 'Change photo' : 'Add photo'}
      </button>
      {profile.avatarPath && (
        <button type="button" className="btn" disabled={busy} onClick={() => void remove()}>
          <Icon icon={Trash2} /> Remove photo
        </button>
      )}
      <p className="small muted basis-full">Private: only you can see it. It's resized on this device before upload.</p>
    </div>
  );
}
