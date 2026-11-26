import '@testing-library/jest-dom/vitest';
import { afterAll, afterEach, beforeAll } from 'vitest';
import { server } from '../mocks/node';
import { resetPriceEndpointConfig, resetServerStore } from '../mocks/serverStore';

export { server };

beforeAll(() => server.listen());
afterEach(() => {
  server.resetHandlers();
  resetServerStore();
  resetPriceEndpointConfig();
});
afterAll(() => server.close());
