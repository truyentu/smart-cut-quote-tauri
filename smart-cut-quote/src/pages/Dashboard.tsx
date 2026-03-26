/**
 * Dashboard page - Stage 0
 * Project overview with draft quotes, active quotes, and customer analytics
 */

import { useState, useEffect } from 'react';
import { Box, Typography, Button, Grid, Divider } from '@mui/material';
import { useNavigate } from 'react-router-dom';
import AddIcon from '@mui/icons-material/Add';
import { useI18n } from '../i18n';
import QuoteGrid from '../components/Dashboard/QuoteGrid';
import CustomerAnalytics from '../components/Dashboard/CustomerAnalytics';
import ExpiringQuotesAlert from '../components/Dashboard/ExpiringQuotesAlert';
import TaskList from '../components/Tasks/TaskList';
import NewQuoteDialog from '../components/Dialogs/NewQuoteDialog';
import { useQuoteStore } from '../stores/quoteStore';
import { DashboardQuote } from '../data/mockData';
import type { QuoteStatus, ProductionStatus } from '../types/quote';

export default function Dashboard() {
  const { t } = useI18n();
  const navigate = useNavigate();
  const [newQuoteOpen, setNewQuoteOpen] = useState(false);
  const savedQuotes = useQuoteStore((state) => state.savedQuotes);
  const loadAllSavedQuotes = useQuoteStore((state) => state.loadAllSavedQuotes);

  // Load saved quotes on mount
  useEffect(() => {
    loadAllSavedQuotes();
  }, [loadAllSavedQuotes]);

  // Convert saved quotes to dashboard format
  const dashboardQuotes: DashboardQuote[] = savedQuotes.map((q) => ({
    id: q.id,
    quoteNo: q.quoteNumber,
    clientName: q.clientName,
    company: q.company,
    amount: q.summary?.total || 0,
    status: (q.status || 'draft') as QuoteStatus,
    productionStatus: (q.productionStatus || null) as ProductionStatus,
    date: q.createdAt.toLocaleDateString('en-AU'),
    createdBy: 'ADMIN',
  }));

  // All Quotes with priority sorting (limit 100)
  // Priority order: Accepted → In Production → Sent → Draft → Rejected → Completed
  const activeQuotes = dashboardQuotes
    .sort((a, b) => {
      const getPriority = (quote: DashboardQuote): number => {
        // Priority 1: Accepted waiting for production
        if (quote.status === 'accepted' && !quote.productionStatus) return 1;
        // Priority 2: In production
        if (quote.productionStatus === 'in_production') return 2;
        // Priority 3: Sent (waiting client response)
        if (quote.status === 'sent') return 3;
        // Priority 4: Draft
        if (quote.status === 'draft') return 4;
        // Priority 5: Rejected
        if (quote.status === 'rejected') return 5;
        // Priority 6: Completed
        if (quote.productionStatus === 'completed') return 6;
        return 7;
      };

      return getPriority(a) - getPriority(b);
    })
    .slice(0, 100);

  const handleNewQuote = () => {
    setNewQuoteOpen(true);
  };

  const handleNext = () => {
    setNewQuoteOpen(false);
    // Navigate to File Upload page (Stage 3)
    navigate('/upload');
  };

  return (
    <Box>
      <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', mb: 3 }}>
        <Typography variant="h4">{t.dashboard.title}</Typography>
        <Button variant="contained" color="primary" startIcon={<AddIcon />} onClick={handleNewQuote}>
          {t.dashboard.newQuote}
        </Button>
      </Box>

      {/* Expiring Quotes Alert */}
      <ExpiringQuotesAlert />

      {/* Task List */}
      <Box sx={{ mb: 4 }}>
        <TaskList />
      </Box>

      <Divider sx={{ my: 4 }} />

      {/* All Quotes (Priority Sorted) */}
      <Box sx={{ mb: 4 }}>
        <Typography variant="h6" sx={{ mb: 2 }}>
          {t.dashboard.allQuotes} ({activeQuotes.length})
        </Typography>
        <Typography variant="caption" color="text.secondary" sx={{ mb: 2, display: 'block' }}>
          Priority: {t.dashboard.statusAccepted} → {t.dashboard.statusInProduction} → {t.dashboard.statusSent} → {t.dashboard.statusDraft} → {t.dashboard.statusRejected} → {t.dashboard.statusCompleted}
        </Typography>
        <QuoteGrid title={t.dashboard.allQuotes} data={activeQuotes} />
      </Box>

      <Divider sx={{ my: 4 }} />

      {/* Customer Analytics */}
      <Box>
        <Typography variant="h6" sx={{ mb: 2 }}>
          {t.dashboard.customerAnalytics}
        </Typography>
        <CustomerAnalytics />
      </Box>

      <NewQuoteDialog open={newQuoteOpen} onClose={() => setNewQuoteOpen(false)} onNext={handleNext} />
    </Box>
  );
}
