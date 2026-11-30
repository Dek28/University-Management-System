import { Logo } from '../components/Brand';

export default function AuthLayout({ title, subtitle, children }) {
  return (
    <div className="flex min-h-full items-center justify-center bg-gradient-to-br from-navy-900 to-navy-700 p-4">
      <div className="w-full max-w-md rounded-2xl bg-white p-6 shadow-2xl sm:p-8">
        <div className="mb-6 flex flex-col items-center text-center">
          <Logo size={72} />
          <h1 className="mt-3 text-xl font-bold">SOS University</h1>
          <p className="text-sm text-muted">Management System</p>
        </div>
        <h2 className="text-lg font-semibold">{title}</h2>
        {subtitle && <p className="mb-4 text-sm text-muted">{subtitle}</p>}
        {children}
      </div>
    </div>
  );
}
