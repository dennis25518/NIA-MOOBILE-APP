import React from 'react';
import { Alert, Text } from 'react-native';
import { act, fireEvent, render, waitFor } from '@testing-library/react-native';
import * as Sentry from '@sentry/react-native';
import { AppErrorBoundary } from '../../components/common/AppErrorBoundary';
import { ContactsDisclosureModal } from '../../components/common/ContactsDisclosureModal';
import { ModalOfflinePill } from '../../components/common/ModalOfflinePill';
import { SafetyActionsSheet } from '../../components/common/SafetyActionsSheet';
import { networkMonitor } from '../../lib/core/networkManager';
import { LIGHT_COLORS } from '../../lib/core/themeContext';
import { submitContentReport } from '../../lib/safety/reportService';

jest.mock('../../lib/core/themeContext', () => {
  const actual = jest.requireActual('../../lib/core/themeContext');
  return {
    ...actual,
    useTheme: () => ({
      mode: 'light',
      isDark: false,
      colors: actual.LIGHT_COLORS,
      setMode: jest.fn(),
      toggleMode: jest.fn(),
    }),
  };
});

jest.mock('../../lib/safety/reportService', () => {
  const actual = jest.requireActual('../../lib/safety/reportService');
  return {
    ...actual,
    submitContentReport: jest.fn(),
  };
});

jest.mock('../../lib/auth/blockService', () => ({
  blockSeller: jest.fn().mockResolvedValue({ ok: true }),
}));

const mockSubmitReport = submitContentReport as jest.Mock;

describe('Compliance and reliability UI components', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    networkMonitor.reportOnline();
  });

  afterEach(() => {
    networkMonitor.reportOnline();
  });

  describe('AppErrorBoundary', () => {
    it('renders healthy children normally', async () => {
      const { getByText } = await render(
        <AppErrorBoundary>
          <Text>App is healthy</Text>
        </AppErrorBoundary>
      );

      expect(getByText('App is healthy')).toBeTruthy();
    });

    it('catches render errors, reports them to Sentry, and recovers on Reload Screen', async () => {
      const consoleErrorSpy = jest.spyOn(console, 'error').mockImplementation(() => {});
      let shouldThrow = true;

      const ProblemChild = () => {
        if (shouldThrow) {
          throw new Error('Boom during render');
        }
        return <Text>Recovered screen</Text>;
      };

      try {
        const { getByText } = await render(
          <AppErrorBoundary>
            <ProblemChild />
          </AppErrorBoundary>
        );

        expect(getByText('Something went wrong')).toBeTruthy();
        expect(Sentry.captureException).toHaveBeenCalledWith(
          expect.objectContaining({ message: 'Boom during render' }),
          expect.objectContaining({ extra: expect.any(Object) })
        );

        shouldThrow = false;
        await fireEvent.press(getByText('Reload Screen'));

        expect(getByText('Recovered screen')).toBeTruthy();
      } finally {
        consoleErrorSpy.mockRestore();
      }
    });
  });

  describe('ContactsDisclosureModal', () => {
    it('renders nothing when hidden', async () => {
      const { queryByText } = await render(
        <ContactsDisclosureModal visible={false} onCancel={jest.fn()} onAccept={jest.fn()} />
      );

      expect(queryByText('Find People You Know on NIA')).toBeNull();
    });

    it('shows Google Play disclosure text and triggers Continue or Not now callbacks', async () => {
      const onAccept = jest.fn();
      const onCancel = jest.fn();

      const { getByText } = await render(
        <ContactsDisclosureModal visible onCancel={onCancel} onAccept={onAccept} />
      );

      expect(getByText('Find People You Know on NIA')).toBeTruthy();
      expect(LIGHT_COLORS.primaryBg).toBe('#000000');

      await fireEvent.press(getByText('Continue'));
      expect(onAccept).toHaveBeenCalledTimes(1);

      await fireEvent.press(getByText('Not now'));
      expect(onCancel).toHaveBeenCalledTimes(1);
    });
  });

  describe('ModalOfflinePill', () => {
    it('stays hidden online and appears when the network monitor goes offline', async () => {
      const { queryByText, getByText } = await render(<ModalOfflinePill />);

      expect(queryByText('Poor or no connection · Reconnecting...')).toBeNull();

      await act(async () => {
        networkMonitor.reportOffline();
      });
      expect(getByText('Poor or no connection · Reconnecting...')).toBeTruthy();

      await act(async () => {
        networkMonitor.reportOnline();
      });
      expect(queryByText('Poor or no connection · Reconnecting...')).toBeNull();
    });
  });

  describe('SafetyActionsSheet', () => {
    it('shows Report and Block for another seller, and hides Block for your own account', async () => {
      const { getByText, rerender, queryByText } = await render(
        <SafetyActionsSheet
          visible
          inline
          onClose={jest.fn()}
          targetType="listing"
          targetId="post-1"
          targetSellerId="seller-2"
          targetSellerName="Juma Motors"
          currentSellerId="seller-1"
        />
      );

      expect(getByText('Report post')).toBeTruthy();
      expect(getByText('Block Juma Motors')).toBeTruthy();

      await rerender(
        <SafetyActionsSheet
          visible
          inline
          onClose={jest.fn()}
          targetType="listing"
          targetId="post-1"
          targetSellerId="seller-1"
          targetSellerName="My Shop"
          currentSellerId="seller-1"
        />
      );

      expect(getByText('Report post')).toBeTruthy();
      expect(queryByText('Block My Shop')).toBeNull();
    });

    it('lets a user pick a reason and submit a content report', async () => {
      const alertSpy = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
      mockSubmitReport.mockResolvedValueOnce({ ok: true });
      const onClose = jest.fn();
      const onReported = jest.fn();

      try {
        const { getByText } = await render(
          <SafetyActionsSheet
            visible
            inline
            onClose={onClose}
            targetType="listing"
            targetId="post-42"
            targetSellerId="seller-2"
            targetSellerName="Juma Motors"
            currentSellerId="seller-1"
            onReported={onReported}
          />
        );

        await fireEvent.press(getByText('Report post'));
        await fireEvent.press(getByText('Scam or fraud'));
        await fireEvent.press(getByText('Submit Report'));

        await waitFor(() => {
          expect(mockSubmitReport).toHaveBeenCalledWith({
            targetType: 'listing',
            targetId: 'post-42',
            targetSellerId: 'seller-2',
            reporterId: 'seller-1',
            reason: 'Scam or fraud',
            details: '',
          });
          expect(onReported).toHaveBeenCalledTimes(1);
          expect(onClose).toHaveBeenCalledTimes(1);
        });
      } finally {
        alertSpy.mockRestore();
      }
    });
  });
});
