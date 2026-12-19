import { createBrowserRouter, Navigate, type RouteObject } from 'react-router-dom';
import { AppLayout, type LayoutHandle } from '@/components/layout/AppLayout';
import { GuestOnly } from '@/components/routing/GuestOnly';
import { HomeRedirect } from '@/components/routing/HomeRedirect';
import { RequireAuth } from '@/components/routing/RequireAuth';
import { paths } from '@/lib/paths';
import AddCompany from '@/pages/AddCompany';
import Ask from '@/pages/Ask';
import Profile, { ProfileOAuthReturn } from '@/pages/Profile';
import Reports from '@/pages/Reports';
import Companies from '@/pages/Companies';
import Contracts from '@/pages/Contracts';
import ContractReader from '@/pages/ContractReader';
import AppDetail from '@/pages/AppDetail';
import Applications from '@/pages/Applications';
import Approvals from '@/pages/Approvals';
import CompanyPage from '@/pages/CompanyPage';
import ForgotPassword from '@/pages/ForgotPassword';
import Help from '@/pages/Help';
import AddManually from '@/pages/AddManually';
import Integrations from '@/pages/Integrations';
import Invite from '@/pages/Invite';
import Execution from '@/pages/Execution';
import Licences from '@/pages/Licences';
import NotFound from '@/pages/NotFound';
import Notifications from '@/pages/Notifications';
import Onboarding from '@/pages/Onboarding';
import Overview from '@/pages/Overview';
import Subscriptions from '@/pages/Subscriptions';
import SignedOut from '@/pages/SignedOut';
import SignIn from '@/pages/SignIn';
import SignUp from '@/pages/SignUp';
import SavingsIdeas from '@/pages/SavingsIdeas';
import Settings from '@/pages/Settings';
import Privacy from '@/pages/Privacy';
import Terms from '@/pages/Terms';
import Usage from '@/pages/Usage';
import People from '@/pages/People';
import Platform from '@/pages/Platform';
import Renewals from '@/pages/Renewals';
import Vendors from '@/pages/Vendors';
import Verify from '@/pages/Verify';

const fullBleed: LayoutHandle = { fullBleed: true };

/** All routes. Exported separately so tests can mount them in a memory router. */
export const routes: RouteObject[] = [
  // Public, for guests only: signed-in visitors are sent to their last company
  {
    element: <GuestOnly />,
    children: [
      { path: paths.login, element: <SignIn /> },
      { path: paths.signup, element: <SignUp /> },
      { path: paths.forgotPassword, element: <ForgotPassword /> },
    ],
  },

  // Public for everyone
  { path: paths.verify, element: <Verify /> },
  { path: paths.invite, element: <Invite /> },
  { path: paths.signedOut, element: <SignedOut /> },
  { path: paths.terms, element: <Terms /> },
  { path: paths.privacy, element: <Privacy /> },

  // Signed in
  {
    element: <RequireAuth />,
    children: [
      { path: '/', element: <HomeRedirect /> },
      { path: paths.companies, element: <Companies /> },
      { path: paths.newCompany, element: <AddCompany /> },
      { path: paths.onboarding, element: <Onboarding /> },
      { path: paths.profile, element: <Profile /> },
      // The server sends the browser back here after connecting Google or Microsoft
      { path: paths.profileOAuthReturn, element: <ProfileOAuthReturn /> },
      { path: paths.help, element: <Help /> },
      // SpendWise staff console: its own shell; anyone who isn't staff sees NotFound
      { path: paths.platform, element: <Platform /> },
      {
        path: paths.company,
        element: <AppLayout />,
        children: [
          { index: true, element: <Navigate to="overview" replace /> },
          { path: 'overview', element: <Overview /> },
          { path: 'ask', element: <Ask />, handle: fullBleed },
          { path: 'ask/:conversationId', element: <Ask />, handle: fullBleed },
          { path: 'subscriptions', element: <Subscriptions /> },
          { path: 'applications', element: <Applications /> },
          // One page, two addresses: subscriptions/:id (Subscriptions, Vendors, Ctrl K) and the older applications/:appId
          { path: 'applications/:appId', element: <AppDetail /> },
          { path: 'subscriptions/:id', element: <AppDetail /> },
          { path: 'usage', element: <Usage /> },
          { path: 'people', element: <People /> },
          { path: 'renewals', element: <Renewals /> },
          { path: 'vendors', element: <Vendors /> },
          { path: 'contracts', element: <Contracts /> },
          { path: 'contracts/read', element: <ContractReader /> },
          { path: 'savings-ideas', element: <SavingsIdeas /> },
          { path: 'recommendations', element: <Navigate to="../savings-ideas" replace /> },
          { path: 'vendors', element: <Vendors /> },
          { path: 'licences', element: <Licences /> },
          { path: 'execution', element: <Execution /> },
          { path: 'approvals', element: <Approvals /> },
          { path: 'integrations', element: <Integrations /> },
          { path: 'integrations/add', element: <AddManually /> },
          { path: 'reports', element: <Reports /> },
          { path: 'notifications', element: <Notifications /> },
          { path: 'settings', element: <Settings /> },
          { path: ':page', element: <CompanyPage /> },
        ],
      },
    ],
  },

  { path: '*', element: <NotFound /> },
];

export const router = createBrowserRouter(routes, { basename: import.meta.env.BASE_URL });
