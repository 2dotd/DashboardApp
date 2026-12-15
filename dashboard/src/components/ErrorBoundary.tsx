import React from 'react';
import { Banner } from '@astryxdesign/core/Banner';
import { Button } from '@astryxdesign/core/Button';
import { VStack } from '@astryxdesign/core/Stack';
import { Text } from '@astryxdesign/core/Text';

interface ErrorBoundaryProps {
  resetKey: string;
  remoteName: string;
  remoteEntry: string;
  onRetry: () => void;
  children: React.ReactNode;
}

interface ErrorBoundaryState {
  hasError: boolean;
  errorMessage: string;
}

export class ErrorBoundary extends React.Component<ErrorBoundaryProps, ErrorBoundaryState> {
  constructor(props: ErrorBoundaryProps) {
    super(props);
    this.state = { hasError: false, errorMessage: '' };
  }

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return {
      hasError: true,
      errorMessage: error?.message || 'Không thể tải remote module.',
    };
  }

  componentDidUpdate(prevProps: ErrorBoundaryProps): void {
    if (prevProps.resetKey !== this.props.resetKey && this.state.hasError) {
      this.setState({ hasError: false, errorMessage: '' });
    }
  }

  render(): React.ReactNode {
    if (this.state.hasError) {
      return (
        <Banner
          status="error"
          title={`Không thể kết nối tới app con "${this.props.remoteName}"`}
          description={this.state.errorMessage}
          collapsible={false}
          endContent={
            <Button
              variant="primary"
              size="sm"
              label="Thử tải lại"
              onClick={() => {
                this.setState({ hasError: false, errorMessage: '' });
                this.props.onRetry();
              }}
            />
          }
        >
          <VStack gap={1}>
            <Text type="supporting" color="secondary">
              Entry URL: <code>{this.props.remoteEntry}</code>
            </Text>
            <Text type="supporting" color="secondary">
              Kiểm tra lại xem app con đã chạy chưa, có bật CORS header (
              <code>Access-Control-Allow-Origin: *</code>) và expose đúng module chưa.
            </Text>
          </VStack>
        </Banner>
      );
    }

    return this.props.children;
  }
}
