import { StrictMode } from "react"
import { createRoot } from "react-dom/client"
import { createBrowserRouter, RouterProvider, Navigate } from "react-router-dom"
import LoginPage from "./pages/LoginPage"
import { AuthProvider } from "./context/Authcontext"
import ProtectedRoute from "./components/layout/ProtectedRoute"
import { Dashboard } from "./pages/Dashboard"
import '../styles/globals.css'  
import AcademiejarenPage from "./pages/AcademiejarenPage"
import EvenementenPage from "./pages/EvenementenPage"
import DataAnalysePage from "./pages/DataAnalysePage"
import TicketingPage from "./pages/TicketingPage"
import TicketingEventSettingsPage from "./pages/TicketingEventSettingsPage"
import MailingPage from "./pages/MailingPage"
import QRPage from "./pages/QRPage"
import TrashPage from "./pages/TrashPage"
import TTOverviewPage from "./pages/TTOverviewPage"
import FeedbackPage from "./pages/FeedbackPage"
import FeedbackEditorPage from "./pages/FeedbackEditorPage"
import FeedbackResultsPage from "./pages/FeedbackResultsPage"
import PublicFeedbackPage from "./pages/public/PublicFeedbackPage"
import PublicEventsPage from "./pages/public/PublicEventsPage"
import PublicEventDetailPage from "./pages/public/PublicEventDetailPage"
import PublicTicketPage from "./pages/public/PublicTicketPage"
import PublicCancelPage from "./pages/public/PublicCancelPage"
import PublicPastEventsPage from "./pages/public/PublicPastEventsPage"
import DebugPage from "./pages/DebugPage"
import WebsiteWallPage from "./pages/public/WebsiteWallPage"


const router = createBrowserRouter([
  {
    path: "/login",
    element: <LoginPage />,
  },
  // ── Publieke ticketing (geen login nodig) — home is "/" ──
  {
    path: "/",
    element: <PublicEventsPage />,
  },
  {
    path: "/inschrijven",
    element: <Navigate to="/" replace />,
  },
  {
    path: "/inschrijven/afgelopen",
    element: <Navigate to="/afgelopen" replace />,
  },
  {
    path: "/events/:slug",
    element: <PublicEventDetailPage />,
  },
  {
    path: "/inschrijven/:slug",
    element: <PublicEventDetailPage />,
  },
  {
    path: "/afgelopen",
    element: <PublicPastEventsPage />,
  },
  {
    path: "/embed/events",
    element: <WebsiteWallPage kind="event" />,
  },
  {
    path: "/embed/workshops",
    element: <WebsiteWallPage kind="workshop" />,
  },
  {
    path: "/embed/projects",
    element: <WebsiteWallPage kind="project" />,
  },
  {
    path: "/ticket/:eventSlug/:token",
    element: <PublicTicketPage />,
  },
  {
    path: "/uitschrijven/:token",
    element: <PublicCancelPage />,
  },
  // Publiek feedbackformulier (korte link voor QR-codes)
  {
    path: "/f/:slug",
    element: <PublicFeedbackPage />,
  },
  // ── Admin (Microsoft-login via ProtectedRoute) ──
  {
    element: <ProtectedRoute />,
    children: [
      {
        path: "/dashboard",
        element: <Dashboard />,
      },
      {
        path: "/academiejaren",
        element: <AcademiejarenPage />,
      },
      {
        path: "/evenementen",
        element: <EvenementenPage  />,
      },
      {
        path: "/analyse", 
        element: <DataAnalysePage />,
      },
      {
        path: "/ticketing",
        element: <TicketingPage />,
      },
      {
        path: "/ticketing/:id",
        element: <TicketingEventSettingsPage />,
      },
      {
        path: "/mailing",
        element: <MailingPage />,
      },    
      {
        path: "/qr",
        element: <QRPage />,
      },     
      {
        path: "/feedback",
        element: <FeedbackPage />,
      },
      {
        path: "/feedback/nieuw",
        element: <FeedbackEditorPage />,
      },
      {
        path: "/feedback/:id",
        element: <FeedbackEditorPage />,
      },
      {
        path: "/feedback/:id/antwoorden",
        element: <FeedbackResultsPage />,
      },  
      {
        path: "/ttoverview",
        element: <TTOverviewPage />,
      },  
      {
        path: "/debug",
        element: <DebugPage />,
      },
      {
        path: "/prullenbak",
        element: <TrashPage />,
      },      
    ],
  },
])

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <AuthProvider>
      <RouterProvider router={router} />
    </AuthProvider>
  </StrictMode>
)