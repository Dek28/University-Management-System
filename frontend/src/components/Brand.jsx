import logo from '../assets/logo.jpeg';

/** Circular logo (source image has a white background, so it sits on a white disc). */
export const Logo = ({ size = 40 }) => (
  <span className="inline-flex shrink-0 items-center justify-center overflow-hidden rounded-full bg-white" style={{ width: size, height: size }}>
    <img src={logo} alt="SOS University logo" className="h-full w-full scale-[1.3] object-contain" />
  </span>
);

export const BrandName = ({ tone = 'light' }) => (
  <div className={tone === 'light' ? 'text-white' : 'text-ink'}>
    <p className="text-sm font-bold leading-tight">SOS University</p>
    <p className="text-xs leading-tight opacity-80">Management System</p>
  </div>
);
