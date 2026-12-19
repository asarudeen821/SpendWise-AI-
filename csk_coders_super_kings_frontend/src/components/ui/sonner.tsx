import { Toaster as Sonner, type ToasterProps } from 'sonner';

/** App-wide toasts. Mounted once in App.tsx; call toast() from anywhere. */
export function Toaster(props: ToasterProps) {
  return (
    <Sonner
      position="top-right"
      richColors
      closeButton
      toastOptions={{ style: { fontFamily: 'var(--font-sans)', borderRadius: '12px' } }}
      {...props}
    />
  );
}
