import { Sidebar } from './Sidebar';
import { Header } from './Header';
import { Toaster } from 'sonner';

interface AppLayoutProps {
  children: React.ReactNode;
  title: string;
  subtitle?: string;
  /** Optional buttons rendered right in the header. */
  actions?: React.ReactNode;
}

export function AppLayout({ children, title, subtitle, actions }: AppLayoutProps) {
  return (
    <div className="min-h-screen bg-zinc-50/60">
      <Sidebar />
      <Toaster
        position="top-right"
        toastOptions={{
          style: {
            borderRadius: '8px',
            border: '1px solid #e4e4e7',
            fontSize: '13px',
          },
        }}
      />
      {/* Main content: offset for sidebar */}
      <div className="pl-64 print:pl-0">
        <Header title={title} subtitle={subtitle} actions={actions} />
        <main className="px-8 py-8 print:px-0">{children}</main>
      </div>
    </div>
  );
}