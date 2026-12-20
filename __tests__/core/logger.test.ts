import * as Sentry from '@sentry/react-native';
import { logInfo, reportError, setLoggerUser } from '../../lib/core/logger';

describe('Error reporting and Sentry logger', () => {
  const warnSpy = jest.spyOn(console, 'warn').mockImplementation(() => {});

  beforeEach(() => {
    jest.clearAllMocks();
  });

  afterAll(() => {
    warnSpy.mockRestore();
  });

  describe('reportError', () => {
    it('wraps string errors, tags the context, attaches details, and reports to Sentry', () => {
      const mockSetTag = jest.fn();
      const mockSetContext = jest.fn();
      (Sentry.withScope as jest.Mock).mockImplementationOnce((cb) => {
        cb({ setTag: mockSetTag, setContext: mockSetContext });
      });

      reportError('uploadQueue', 'Upload timed out', { fileCount: 2 });

      expect(mockSetTag).toHaveBeenCalledWith('nia.context', 'uploadQueue');
      expect(mockSetContext).toHaveBeenCalledWith('details', { fileCount: 2 });
      expect(Sentry.captureException).toHaveBeenCalledWith(expect.any(Error));
      const reportedErr = (Sentry.captureException as jest.Mock).mock.calls[0][0] as Error;
      expect(reportedErr.message).toBe('Upload timed out');
    });

    it('passes existing Error instances straight through to Sentry', () => {
      const original = new Error('Database write failed');
      reportError('listingSave', original);

      expect(Sentry.captureException).toHaveBeenCalledWith(original);
    });
  });

  describe('logInfo', () => {
    it('records a Sentry breadcrumb and structured info log', () => {
      logInfo('Listing published', { category: 'vehicles' });

      expect(Sentry.addBreadcrumb).toHaveBeenCalledWith({
        category: 'nia.info',
        message: 'Listing published',
        level: 'info',
        data: { category: 'vehicles' },
      });
      expect(Sentry.logger.info).toHaveBeenCalledWith('Listing published', {
        category: 'vehicles',
      });
    });
  });

  describe('setLoggerUser', () => {
    it('binds only pseudonymous ID and trimmed display name capped at 60 characters', () => {
      const longName = `  ${'A'.repeat(80)}  `;
      setLoggerUser({
        id: 42,
        full_name: longName,
      });

      expect(Sentry.setUser).toHaveBeenCalledWith({
        id: '42',
        username: 'A'.repeat(60),
      });
    });

    it('clears the Sentry user when seller is null or missing an ID', () => {
      setLoggerUser(null);
      expect(Sentry.setUser).toHaveBeenLastCalledWith(null);

      setLoggerUser({ full_name: 'No ID Seller' });
      expect(Sentry.setUser).toHaveBeenLastCalledWith(null);
    });
  });
});
