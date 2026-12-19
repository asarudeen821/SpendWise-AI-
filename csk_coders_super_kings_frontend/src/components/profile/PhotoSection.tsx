import { useRef, useState, type ChangeEvent } from 'react';
import { Upload } from 'lucide-react';
import { toast } from 'sonner';
import type { Avatar, Profile } from '@/api/profile';
import { UserAvatar } from '@/components/common/UserAvatar';
import { Button } from '@/components/ui/button';
import { profileErrorText, useSetInitials, useUploadPhoto } from '@/hooks/useProfile';
import { InitialsDialog } from './InitialsDialog';
import { ProfileSection } from './ProfileSection';

const PHOTO_TYPES = ['image/png', 'image/jpeg', 'image/webp'];
const PHOTO_MAX_BYTES = 5 * 1024 * 1024;

/** Photo: upload one, or use initials. Undo goes back to the previous initials when there were some. */
export function PhotoSection({ profile }: { profile: Profile }) {
  const fileRef = useRef<HTMLInputElement>(null);
  const [dialogOpen, setDialogOpen] = useState(false);
  const upload = useUploadPhoto();
  const initials = useSetInitials();

  /** A previous photo is deleted by the server, so only initials can be brought back. */
  const undoTo = (before: Avatar) =>
    before.kind === 'INITIALS'
      ? {
          action: {
            label: 'Undo',
            onClick: () =>
              initials.mutate(
                { initials: before.initials, colour: before.colour },
                {
                  onSuccess: () => toast.success('Change undone'),
                  onError: (e) =>
                    toast.error(profileErrorText(e, "We couldn't undo that. Try again.")),
                },
              ),
          },
        }
      : {};

  const onFile = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = ''; // the same file can be picked again
    if (!file) return;
    if (!PHOTO_TYPES.includes(file.type))
      return void toast.error('Photo must be a PNG, JPG or WebP');
    if (file.size > PHOTO_MAX_BYTES) return void toast.error('Photo must be 5 MB or smaller');

    const before = profile.avatar;
    upload.mutate(file, {
      onSuccess: () => toast.success('Photo updated', undoTo(before)),
      onError: (err) =>
        toast.error(profileErrorText(err, "We couldn't upload your photo. Try again.")),
    });
  };

  const saveInitials = (value: { initials: string; colour: string }) => {
    const before = profile.avatar;
    initials.mutate(value, {
      onSuccess: () => {
        setDialogOpen(false);
        toast.success('Initials saved', undoTo(before));
      },
      onError: (err) =>
        toast.error(profileErrorText(err, "We couldn't save your initials. Try again.")),
    });
  };

  return (
    <ProfileSection
      title="Photo"
      description="Helps teammates recognise you in approvals and comments."
    >
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center">
        <UserAvatar name={profile.name} avatar={profile.avatar} size="lg" />
        <div className="grid gap-2">
          <div className="flex flex-wrap gap-2">
            <Button
              type="button"
              onClick={() => fileRef.current?.click()}
              disabled={upload.isPending}
            >
              <Upload aria-hidden="true" />
              {upload.isPending ? 'Uploading…' : 'Upload photo'}
            </Button>
            <Button type="button" variant="outline" onClick={() => setDialogOpen(true)}>
              Use initials
            </Button>
          </div>
          <p className="text-xs text-muted-foreground">
            PNG, JPG or WebP, up to 5 MB. We crop it to a square.
          </p>
        </div>
        <input
          ref={fileRef}
          type="file"
          accept={PHOTO_TYPES.join(',')}
          className="sr-only"
          tabIndex={-1}
          aria-label="Choose a photo"
          onChange={onFile}
        />
      </div>

      <InitialsDialog
        profile={profile}
        open={dialogOpen}
        onOpenChange={setDialogOpen}
        busy={initials.isPending}
        onSave={saveInitials}
      />
    </ProfileSection>
  );
}
