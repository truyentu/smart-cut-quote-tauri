import React from 'react';
import { Box, Button, Paper, Typography } from '@mui/material';
import ErrorOutlineIcon from '@mui/icons-material/ErrorOutline';
import RefreshIcon from '@mui/icons-material/Refresh';
import HomeIcon from '@mui/icons-material/Home';
import { reportCrashSilently } from '../../services/feedbackService';

interface State {
  hasError: boolean;
  errorMessage: string;
}

export default class AppErrorBoundary extends React.Component<
  { children: React.ReactNode },
  State
> {
  state: State = { hasError: false, errorMessage: '' };

  static getDerivedStateFromError(error: Error): State {
    return {
      hasError: true,
      errorMessage: error?.message || 'Lỗi không xác định',
    };
  }

  componentDidCatch(error: Error, info: React.ErrorInfo): void {
    void reportCrashSilently({
      layer: 'react',
      message: error?.message || 'React render crash',
      stack: [error?.stack, info?.componentStack].filter(Boolean).join('\n--- Component Stack ---\n'),
    });
  }

  private handleReload = () => {
    this.setState({ hasError: false, errorMessage: '' });
  };

  private handleGoHome = () => {
    this.setState({ hasError: false, errorMessage: '' });
    if (typeof window !== 'undefined') {
      window.location.href = '/';
    }
  };

  render() {
    if (!this.state.hasError) {
      return this.props.children;
    }

    return (
      <Box
        sx={{
          minHeight: '100vh',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          bgcolor: '#f5f7fa',
          p: 3,
        }}
      >
        <Paper sx={{ maxWidth: 520, p: 3.5, textAlign: 'center', borderRadius: 2 }}>
          <ErrorOutlineIcon color="error" sx={{ fontSize: 52, mb: 1 }} />
          <Typography variant="h6" fontWeight={700} gutterBottom>
            Ứng dụng vừa gặp sự cố đột xuất
          </Typography>
          <Typography variant="body2" color="text.secondary" sx={{ mb: 2 }}>
            Báo cáo lỗi kỹ thuật đã được gửi ngầm về đội ngũ SmartCut để khắc phục nhanh nhất.
            Dữ liệu đã lưu của bạn vẫn an toàn.
          </Typography>
          {this.state.errorMessage && (
            <Box
              sx={{
                p: 1.25,
                mb: 2.5,
                bgcolor: '#fff5f5',
                border: '1px solid #fecaca',
                borderRadius: 1,
                fontFamily: 'monospace',
                fontSize: 12,
                color: '#991b1b',
                textAlign: 'left',
                wordBreak: 'break-word',
              }}
            >
              {this.state.errorMessage}
            </Box>
          )}
          <Box sx={{ display: 'flex', gap: 1.5, justifyContent: 'center' }}>
            <Button variant="contained" startIcon={<RefreshIcon />} onClick={this.handleReload}>
              Thử lại màn hình này
            </Button>
            <Button variant="outlined" startIcon={<HomeIcon />} onClick={this.handleGoHome}>
              Về trang chủ
            </Button>
          </Box>
        </Paper>
      </Box>
    );
  }
}
