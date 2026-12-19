import { useState } from 'react';
import { QueryClientProvider } from '@tanstack/react-query';
import { MotionConfig } from 'framer-motion';
import { RouterProvider } from 'react-router-dom';
import { useCardDepth } from '@/components/design/useCardDepth';
import { Toaster } from '@/components/ui/sonner';
import { createQueryClient } from '@/lib/queryClient';
import { router } from '@/router';

export default function App() {
  const [queryClient] = useState(createQueryClient);
  // Looks only: light and a little 3D lean on cards under the mouse
  useCardDepth();

  return (
    // Every framer-motion animation in the app follows the system "reduce motion" setting
    <MotionConfig reducedMotion="user">
      <QueryClientProvider client={queryClient}>
        <RouterProvider router={router} />
        <Toaster />
      </QueryClientProvider>
    </MotionConfig>
  );
}
