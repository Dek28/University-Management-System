import '@testing-library/jest-dom/vitest';
import { configure } from '@testing-library/react';

// Pages are loaded lazily (route-level code splitting); the first import can take longer than the 1 s default.
configure({ asyncUtilTimeout: 6000 });
