/** Temporary product switches for features that are not ready for users. */
export const FEATURE_FLAGS = {
  topicPractice: true,
  /**
   * Toggle automated QR / online payment checkout UI.
   * Keep `false` until e-commerce notification with Bộ Công Thương is completed.
   * All existing QR/checkout logic is preserved (not deleted) and can be re-enabled
   * by setting NEXT_PUBLIC_ENABLE_ONLINE_QR_PAYMENT=true.
   */
  onlineQrPayment: process.env.NEXT_PUBLIC_ENABLE_ONLINE_QR_PAYMENT === 'true',
} as const;
