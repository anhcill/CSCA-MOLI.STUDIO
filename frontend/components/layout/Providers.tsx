'use client';

import AuthSessionSync from '@/components/auth/AuthSessionSync';
import { ThemeProvider } from '@/context/ThemeContext';
import { LanguageProvider } from '@/context/LanguageContext';
import ConsoleNotice from '@/components/common/ConsoleNotice';

export default function Providers({ children }: { children: React.ReactNode }) {
    return (
        <ThemeProvider>
            <LanguageProvider>
                <ConsoleNotice />
                <AuthSessionSync />
                {children}
            </LanguageProvider>
        </ThemeProvider>
    );
}
