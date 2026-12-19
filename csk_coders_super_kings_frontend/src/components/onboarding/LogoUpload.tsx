import { useRef, useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Upload } from 'lucide-react';
import { toast } from 'sonner';
import { companyKeys, removeLogo, uploadLogo, type CompanySettings } from '@/api/merchant';
import { settingsKeys } from '@/api/settings';
import { Button } from '@/components/ui/button';
import { LOGO_TYPES, validateLogo } from '@/lib/validation/onboarding';
import { errorText } from './helpers';
import { FieldError } from './shared';

interface LogoUploadProps {
  companyId: string;
  logoUrl: string | null;
  /** First letter is shown on the brand colour when there's no logo. */
  name: string;
  colour: string;
}

/** Logo tile with Upload and Remove. Uploads straight away; the rest of the form saves on Continue. */
export function LogoUpload({ companyId, logoUrl, name, colour }: LogoUploadProps) {
  const input = useRef<HTMLInputElement>(null);
  const queryClient = useQueryClient();
  const [error, setError] = useState<string | null>(null);

  const setLogo = (url: string | null) => {
    queryClient.setQueryData<CompanySettings>(companyKeys.settings(companyId), (old) =>
      old ? { ...old, logoUrl: url } : old,
    );
    // Company settings shows logo changes in its audit log
    void queryClient.invalidateQueries({ queryKey: settingsKeys.audit(companyId) });
  };

  const upload = useMutation({
    mutationFn: uploadLogo,
    onSuccess: ({ logoUrl: url }) => {
      setLogo(url);
      toast.success('Logo uploaded');
    },
    onError: (err) => setError(errorText(err, "We couldn't upload your logo. Try again.")),
  });

  const remove = useMutation({
    mutationFn: removeLogo,
    onSuccess: () => {
      setLogo(null);
      toast.success('Logo removed');
    },
    onError: () => toast.error("We couldn't remove your logo. Try again."),
  });

  function onPick(file: File | undefined) {
    if (!file) return;
    const problem = validateLogo(file);
    setError(problem);
    if (!problem) upload.mutate(file);
  }

  const initial = name.trim().charAt(0).toUpperCase() || 'A';
  const busy = upload.isPending || remove.isPending;

  return (
    <div className="flex items-center gap-4">
      <span
        className="grid size-16 shrink-0 place-items-center overflow-hidden rounded-card font-heading text-2xl font-bold text-white"
        style={{ backgroundColor: logoUrl ? undefined : colour }}
      >
        {logoUrl ? (
          <img src={logoUrl} alt={`${name} logo`} className="size-full bg-card object-contain" />
        ) : (
          <span aria-hidden="true">{initial}</span>
        )}
      </span>
      <div className="grid min-w-0 gap-1.5">
        <p className="text-sm font-semibold">Company logo</p>
        <div className="flex flex-wrap items-center gap-3">
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => input.current?.click()}
            disabled={busy}
            aria-describedby={error ? 'logo-error logo-hint' : 'logo-hint'}
          >
            <Upload aria-hidden="true" />
            {upload.isPending ? 'Uploading…' : logoUrl ? 'Change logo' : 'Upload logo'}
          </Button>
          {logoUrl && (
            <Button
              type="button"
              variant="link"
              size="link"
              onClick={() => remove.mutate()}
              disabled={busy}
              className="text-sm"
            >
              Remove
            </Button>
          )}
        </div>
        <p id="logo-hint" className="text-xs text-muted-foreground">
          PNG, JPG or WebP up to 1 MB. Square works best. Optional.
        </p>
        <FieldError id="logo-error">{error}</FieldError>
        <input
          ref={input}
          type="file"
          accept={LOGO_TYPES.join(',')}
          className="sr-only"
          tabIndex={-1}
          aria-hidden="true"
          data-testid="logo-input"
          onChange={(event) => {
            onPick(event.target.files?.[0]);
            event.target.value = '';
          }}
        />
      </div>
    </div>
  );
}
