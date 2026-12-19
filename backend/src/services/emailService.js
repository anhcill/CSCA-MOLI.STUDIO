const axios = require('axios');
const { getPrimaryFrontendUrl } = require('../utils/frontendUrl');

/**
 * Email Service - Brevo (Sendinblue) SMTP
 */
class EmailService {
  constructor() {
    this.apiKey = process.env.BREVO_API_KEY;
    this.criticalApiKey = process.env.BREVO_CRITICAL_API_KEY || this.apiKey;
    this.bulkApiKey = process.env.BREVO_BULK_API_KEY || '';
    this.senderEmail = process.env.EMAIL_SENDER || 'notification@molystudio.online';
    this.senderName = process.env.EMAIL_SENDER_NAME || 'Moly CSCA';
    this.criticalSenderEmail = process.env.EMAIL_CRITICAL_SENDER || this.senderEmail;
    this.criticalSenderName = process.env.EMAIL_CRITICAL_SENDER_NAME || this.senderName;
    this.bulkSenderEmail = process.env.EMAIL_BULK_SENDER || this.senderEmail;
    this.bulkSenderName = process.env.EMAIL_BULK_SENDER_NAME || this.senderName;
    this.marketingSenderEmail = process.env.EMAIL_MARKETING_SENDER || this.criticalSenderEmail;
    this.marketingSenderName = process.env.EMAIL_MARKETING_SENDER_NAME || this.criticalSenderName;
    this.replyToEmail = process.env.EMAIL_REPLY_TO || '';
    this.marketingListId = Number.parseInt(process.env.BREVO_MARKETING_LIST_ID || '', 10);
    this.defaultMarketingListId = Number.parseInt(
      process.env.BREVO_DEFAULT_MARKETING_LIST_ID || '',
      10
    );
    this.criticalMarketingListId = Number.parseInt(
      process.env.BREVO_CRITICAL_MARKETING_LIST_ID || process.env.BREVO_MARKETING_LIST_ID || '',
      10
    );
    this.bulkMarketingListId = Number.parseInt(
      process.env.BREVO_BULK_MARKETING_LIST_ID || '',
      10
    );
    this.criticalReserve = Math.max(
      0,
      Number.parseInt(process.env.BREVO_CRITICAL_RESERVE || '50', 10) || 0
    );
    this.baseUrl = 'https://api.brevo.com/v3';

    this.client = this._createClient(this.apiKey);
    this.criticalClient = this.criticalApiKey === this.apiKey
      ? this.client
      : this._createClient(this.criticalApiKey);
    this.bulkClient = this.bulkApiKey
      ? this._createClient(this.bulkApiKey)
      : null;
  }

  _createClient(apiKey) {
    return axios.create({
      baseURL: this.baseUrl,
      headers: {
        'api-key': apiKey,
        'Content-Type': 'application/json',
      },
      timeout: 15000,
    });
  }

  async _getSuppressedEmails(recipients) {
    const normalized = [...new Set(
      (Array.isArray(recipients) ? recipients : [recipients])
        .map(email => String(email || '').trim().toLowerCase())
        .filter(Boolean)
    )];
    if (!normalized.length) return new Set();

    try {
      const db = this._db || require('../config/database');
      if (process.env.JEST_WORKER_ID && !this._db && !db.query?._isMockFunction) {
        return new Set();
      }
      const isDefaultDbQuery = db.query && db.query.name === 'query' && db.pool && typeof db.pool.query === 'function';
      const runner = isDefaultDbQuery ? db.pool : db;
      if (!runner || typeof runner.query !== 'function') return new Set();

      const result = await runner.query(
        `SELECT LOWER(email) AS email
         FROM email_suppressions
         WHERE LOWER(email) = ANY($1::text[])
           AND reason IN ('hard_bounce', 'complaint')`,
        [normalized]
      );
      return new Set(
        (result?.rows || [])
          .map(row => String(row.email || '').trim().toLowerCase())
          .filter(Boolean)
      );
    } catch {
      return new Set();
    }
  }

  async _send({ to, subject, html, text, account = 'default', throwOnError = false, bypassSuppression = false }) {
    const useCriticalAccount = account === 'critical';
    const apiKey = useCriticalAccount ? this.criticalApiKey : this.apiKey;
    const client = useCriticalAccount ? this.criticalClient : this.client;
    const senderEmail = useCriticalAccount ? this.criticalSenderEmail : this.senderEmail;
    const senderName = useCriticalAccount ? this.criticalSenderName : this.senderName;

    const rawRecipients = (Array.isArray(to) ? to : [to])
      .map(email => String(email || '').trim())
      .filter(Boolean);
    if (!rawRecipients.length) {
      const error = new Error('No recipient email provided');
      if (throwOnError) throw error;
      return { ok: false, sent: false, error: error.message };
    }

    let recipients = rawRecipients;
    if (!bypassSuppression) {
      const suppressed = await this._getSuppressedEmails(rawRecipients);
      if (suppressed.size > 0) {
        recipients = rawRecipients.filter(email => !suppressed.has(email.toLowerCase()));
        if (!recipients.length) {
          console.warn(`Email skipped due to suppression list (${useCriticalAccount ? 'critical' : 'default'} account)`);
          return { ok: false, sent: false, skipped: true, reason: 'suppressed' };
        }
      }
    }

    if (!apiKey) {
      const variableName = useCriticalAccount ? 'BREVO_CRITICAL_API_KEY' : 'BREVO_API_KEY';
      const error = new Error(`${variableName} not configured`);
      console.warn(`${error.message}, email skipped`);
      if (throwOnError) throw error;
      return { ok: false, sent: false, error: error.message };
    }

    try {
      const payload = {
        sender: { email: senderEmail, name: senderName },
        to: recipients.map(email => ({ email })),
        subject,
        htmlContent: html,
        textContent: text || subject,
      };
      if (this.replyToEmail) {
        payload.replyTo = { email: this.replyToEmail, name: senderName };
      }
      const response = await client.post('/smtp/email', payload);
      console.log(`Email sent via Brevo (${useCriticalAccount ? 'critical' : 'default'} account)`);
      return { ok: true, sent: true, messageId: response.data?.messageId };
    } catch (err) {
      const msg = err?.response?.data?.message || err.message;
      console.error(`Email delivery failed (${useCriticalAccount ? 'critical' : 'default'} account): ${msg}`);
      if (throwOnError) throw err;
      return { ok: false, sent: false, error: msg };
    }
  }

  async sendCampaignBatch({ recipients, subject, html, text }) {
    const validRecipients = this._dedupeRecipients(recipients);
    if (!validRecipients.length) throw new Error('No valid recipients');

    const accountConfigs = {
      default: {
        id: 'default',
        apiKey: this.apiKey,
        client: this.client,
        listId: this.defaultMarketingListId,
        senderEmail: this.senderEmail,
        senderName: this.senderName,
      },
      critical: {
        id: 'critical',
        apiKey: this.criticalApiKey,
        client: this.criticalClient,
        listId: this.criticalMarketingListId,
        senderEmail: this.marketingSenderEmail,
        senderName: this.marketingSenderName,
      },
      bulk: {
        id: 'bulk',
        apiKey: this.bulkApiKey,
        client: this.bulkClient,
        listId: this.bulkMarketingListId,
        senderEmail: this.bulkSenderEmail,
        senderName: this.bulkSenderName,
      },
    };
    const availableAccountIds = Object.values(accountConfigs)
      .filter(config => config.apiKey && config.client
        && Number.isInteger(config.listId) && config.listId > 0)
      .map(config => config.id);
    if (!availableAccountIds.length) {
      throw new Error('BREVO_MARKETING_LIST_ID not configured');
    }

    const allocation = await this._allocateBulkRecipients(validRecipients, availableAccountIds);
    const accounts = [];
    for (const part of allocation.parts) {
      const config = accountConfigs[part.id];
      accounts.push(await this._sendMarketingPart({
        ...config,
        recipients: part.recipients,
        subject,
        html,
        text,
        quotaBefore: part.quotaBefore,
        projectedAfter: part.projectedAfter,
      }));
    }

    return {
      sent: validRecipients.length,
      campaignId: accounts[0]?.campaignId || null,
      campaignIds: accounts.map(account => account.campaignId),
      accounts,
      reserveCritical: this.criticalReserve,
    };
  }

  async sendTransactionalBatch({ recipients, subject, html, text }) {
    if (!this.apiKey) throw new Error('BREVO_API_KEY not configured');

    const validRecipients = this._dedupeRecipients(recipients);
    if (!validRecipients.length) throw new Error('No valid recipients');

    const availableAccountIds = ['default'];
    if (this.bulkApiKey && this.bulkClient) availableAccountIds.push('bulk');
    if (this.criticalApiKey) availableAccountIds.push('critical');
    const allocation = await this._allocateBulkRecipients(validRecipients, availableAccountIds);
    const configs = {
      default: {
        client: this.client,
        senderEmail: this.senderEmail,
        senderName: this.senderName,
      },
      critical: {
        client: this.criticalClient,
        senderEmail: this.criticalSenderEmail,
        senderName: this.criticalSenderName,
      },
      bulk: {
        client: this.bulkClient,
        senderEmail: this.bulkSenderEmail,
        senderName: this.bulkSenderName,
      },
    };
    const accounts = [];
    for (const part of allocation.parts) {
      accounts.push(await this._sendTransactionalPart({
        id: part.id,
        ...configs[part.id],
        recipients: part.recipients,
        subject,
        html,
        text,
        quotaBefore: part.quotaBefore,
        projectedAfter: part.projectedAfter,
      }));
    }

    return {
      sent: validRecipients.length,
      accounts,
      reserveCritical: this.criticalReserve,
    };
  }

  _dedupeRecipients(recipients) {
    const uniqueRecipients = new Map();
    (recipients || []).forEach(recipient => {
      const email = String(recipient?.email || '').trim();
      if (!email) return;
      uniqueRecipients.set(email.toLowerCase(), {
        ...recipient,
        email,
        name: String(recipient?.name || email).trim().slice(0, 200),
      });
    });
    return [...uniqueRecipients.values()];
  }

  async _allocateBulkRecipients(recipients, availableAccountIds) {
    const quota = await this.getQuotaStatus();
    const byId = Object.fromEntries(quota.accounts.map(account => [account.id, account]));
    const apiKeys = {
      default: this.apiKey,
      bulk: this.bulkApiKey,
      critical: this.criticalApiKey,
    };
    const seenApiKeys = new Set();
    const order = ['default', 'bulk', 'critical'].filter(id => {
      const apiKey = apiKeys[id];
      if (!availableAccountIds.includes(id) || !apiKey || seenApiKeys.has(apiKey)) return false;
      seenApiKeys.add(apiKey);
      return true;
    });
    const protectedCriticalKey = this.criticalApiKey && this.criticalApiKey !== this.apiKey
      ? this.criticalApiKey
      : null;
    const capacities = {};
    order.forEach(id => {
      const account = byId[id];
      if (!availableAccountIds.includes(id) || account?.status !== 'ok') {
        capacities[id] = 0;
        return;
      }
      const rawRemaining = account.remaining === null || account.remaining === undefined
        ? recipients.length
        : Math.max(0, account.remaining);
      capacities[id] = protectedCriticalKey && apiKeys[id] === protectedCriticalKey
        ? Math.max(0, rawRemaining - this.criticalReserve)
        : rawRemaining;
    });

    const totalCapacity = Object.values(capacities).reduce((sum, value) => sum + value, 0);
    if (totalCapacity < recipients.length) {
      const error = new Error(
        `Brevo chỉ còn ${totalCapacity} lượt có thể dùng cho gửi hàng loạt, cần ${recipients.length}`
      );
      error.code = 'BREVO_QUOTA_INSUFFICIENT';
      error.details = {
        requested: recipients.length,
        available: totalCapacity,
        reserveCritical: this.criticalReserve,
        accounts: quota.accounts,
      };
      throw error;
    }

    const parts = [];
    let offset = 0;
    order.forEach(id => {
      const count = Math.min(capacities[id] || 0, recipients.length - offset);
      if (count <= 0) return;
      const quotaBefore = byId[id]?.remaining ?? null;
      parts.push({
        id,
        recipients: recipients.slice(offset, offset + count),
        quotaBefore,
        projectedAfter: quotaBefore === null ? null : Math.max(0, quotaBefore - count),
      });
      offset += count;
    });
    return { parts, quotaBefore: quota.accounts, reserveCritical: this.criticalReserve };
  }

  async _sendTransactionalPart({
    id,
    client,
    senderEmail,
    senderName,
    recipients,
    subject,
    html,
    text,
    quotaBefore,
    projectedAfter,
  }) {
    const batchSize = 50;
    let sent = 0;
    const messageIds = [];
    for (let index = 0; index < recipients.length; index += batchSize) {
      const chunk = recipients.slice(index, index + batchSize);
      const response = await client.post('/smtp/email', {
        sender: { email: senderEmail, name: senderName },
        subject,
        htmlContent: html,
        textContent: text || subject,
        messageVersions: chunk.map(recipient => ({
          to: [{ email: recipient.email, name: recipient.name }],
          subject,
          htmlContent: recipient.html || html,
          textContent: recipient.text || text || subject,
        })),
      });
      if (response?.data?.messageId) messageIds.push(response.data.messageId);
      if (Array.isArray(response?.data?.messageIds)) messageIds.push(...response.data.messageIds);
      sent += chunk.length;
      if (sent < recipients.length) {
        await new Promise(resolve => setTimeout(resolve, 500));
      }
    }
    return { id, sent, messageIds, quotaBefore, projectedAfter };
  }

  async _sendMarketingPart({
    id,
    client,
    listId,
    senderEmail,
    senderName,
    recipients,
    subject,
    html,
    quotaBefore,
    projectedAfter,
  }) {
    await this._replaceMarketingList(recipients, client, listId);
    const campaignPayload = {
      name: `Admin campaign ${new Date().toISOString()} - ${subject}`.slice(0, 200),
      sender: { email: senderEmail, name: senderName },
      subject,
      previewText: subject,
      htmlContent: html,
      recipients: { listIds: [listId] },
    };
    if (this.replyToEmail) campaignPayload.replyTo = this.replyToEmail;

    const campaign = await client.post('/emailCampaigns', campaignPayload);
    const campaignId = Number(campaign?.data?.id);
    if (!Number.isInteger(campaignId) || campaignId <= 0) {
      throw new Error('Brevo did not return a campaign ID');
    }
    await client.post(`/emailCampaigns/${campaignId}/sendNow`);
    return {
      id,
      sent: recipients.length,
      campaignId,
      listId,
      quotaBefore,
      projectedAfter,
    };
  }

  async _replaceMarketingList(recipients, client, listId) {
    try {
      const removal = await client.post(
        `/contacts/lists/${listId}/contacts/remove`,
        { all: true }
      );
      await this._waitForProcess(removal?.data?.processId, client);
    } catch (error) {
      const message = String(error?.response?.data?.message || '');
      const alreadyEmpty = error?.response?.status === 400
        && message.includes('Contacts already removed from list');
      if (!alreadyEmpty) throw error;
    }

    const imported = await client.post('/contacts/import', {
      jsonBody: recipients.map(recipient => ({
        email: recipient.email,
        attributes: {
          FIRSTNAME: recipient.name,
        },
      })),
      listIds: [listId],
      updateExistingContacts: true,
      emptyContactsAttributes: false,
      disableNotification: true,
    });
    await this._waitForProcess(imported?.data?.processId, client);
  }

  async _waitForProcess(processId, client = this.client) {
    if (!processId) return;
    const deadline = Date.now() + 60000;

    while (Date.now() < deadline) {
      const process = await client.get(`/processes/${processId}`);
      const status = String(process?.data?.status || '').toLowerCase();
      if (status === 'completed') return;
      if (['failed', 'error'].includes(status)) {
        throw new Error(`Brevo process ${processId} failed`);
      }
      await new Promise(resolve => setTimeout(resolve, 1000));
    }

    throw new Error(`Brevo process ${processId} timed out`);
  }

  async getQuotaStatus() {
    const loadAccount = async ({ id, label, apiKey, client }) => {
      if (!apiKey) {
        return { id, label, configured: false, status: 'missing' };
      }

      try {
        const response = await client.get('/account');
        const plans = Array.isArray(response?.data?.plan) ? response.data.plan : [];
        const sendingPlan = plans.find(plan => plan?.creditsType === 'sendLimit') || plans[0] || {};
        const planType = String(sendingPlan.type || 'unknown').toLowerCase();
        const remaining = Number.isFinite(Number(sendingPlan.credits))
          ? Number(sendingPlan.credits)
          : null;
        const dailyLimit = planType === 'free' ? 300 : null;

        return {
          id,
          label,
          configured: true,
          status: 'ok',
          planType,
          creditsType: sendingPlan.creditsType || null,
          remaining,
          dailyLimit,
          usedToday: dailyLimit !== null && remaining !== null
            ? Math.max(0, dailyLimit - remaining)
            : null,
        };
      } catch (error) {
        return {
          id,
          label,
          configured: true,
          status: 'error',
          error: error?.response?.data?.message || 'Không thể đọc quota Brevo',
        };
      }
    };

    const accountRequests = [
      loadAccount({
        id: 'default',
        label: 'Học tập & hệ thống',
        apiKey: this.apiKey,
        client: this.client,
      }),
      loadAccount({
        id: 'critical',
        label: 'Xác minh, OTP, VIP & marketing',
        apiKey: this.criticalApiKey,
        client: this.criticalClient,
      }),
    ];
    if (this.bulkApiKey && this.bulkClient) {
      accountRequests.splice(1, 0, loadAccount({
        id: 'bulk',
        label: 'Gửi bổ sung',
        apiKey: this.bulkApiKey,
        client: this.bulkClient,
      }));
    }
    const accounts = await Promise.all(accountRequests);

    return {
      updatedAt: new Date().toISOString(),
      criticalReserve: this.criticalReserve,
      accounts,
    };
  }

  buildAdminCampaignEmail({
    subject,
    content,
    discountCode,
    actionLabel,
    actionUrl,
    recipientName,
    templateId = 'classic',
  }) {
    const safeContent = this.escapeHtml(content).replace(/\r?\n/g, '<br>');
    const safeCode = discountCode ? this.escapeHtml(discountCode) : '';
    const safeActionUrl = actionUrl ? this.escapeHtml(actionUrl) : '';
    const safeRecipientName = this.escapeHtml(recipientName || 'bạn');
    const safeActionLabel = this.escapeHtml(actionLabel || 'Xem thông tin');
    const categoryLabels = {
      classic: 'Thông báo',
      study: 'Học tập',
      exam: 'Lịch thi',
      spring: 'Lời chúc',
      event: 'Sự kiện',
      promotion: 'Ưu đãi',
    };
    const categoryLabel = categoryLabels[templateId] || categoryLabels.classic;

    const bodyHtml = `
      <h1 style="margin:0 0 20px;color:#111827;font-size:21px;line-height:1.35;font-weight:700;letter-spacing:-0.015em">${this.escapeHtml(subject)}</h1>
      <p style="margin:0 0 16px;font-size:15px;line-height:1.65;color:#3f3f46">Chào ${safeRecipientName},</p>
      <div style="font-size:15px;line-height:1.7;color:#3f3f46">${safeContent}</div>
      ${safeCode ? `
        <div style="margin:24px 0 0;background:#fafafa;border:1px solid #e4e4e7;border-radius:8px;padding:14px 16px">
          <p style="margin:0 0 6px;color:#71717a;font-size:11px;font-weight:600;letter-spacing:0.06em;text-transform:uppercase">Mã ưu đãi</p>
          <p style="margin:0;color:#111827;font-family:'SFMono-Regular',Consolas,'Courier New',monospace;font-size:18px;font-weight:700;letter-spacing:0.08em">${safeCode}</p>
        </div>` : ''}
      ${safeActionUrl ? `
        <div style="margin:24px 0 4px">
          <a href="${safeActionUrl}" style="display:inline-block;padding:11px 20px;background:#111827;color:#ffffff;text-decoration:none;border-radius:7px;font-size:14px;font-weight:600;line-height:1.2">${safeActionLabel}</a>
        </div>` : ''}
      <p style="margin:28px 0 0;padding-top:20px;border-top:1px solid #f4f4f5;font-size:14px;line-height:1.6;color:#52525b">
        Trân trọng,<br>
        <strong style="color:#111827;font-weight:600">Đội ngũ Moly CSCA</strong>
      </p>`;

    return this._wrapper({
      title: subject,
      category: categoryLabel,
      preheader: `${subject} — Thông báo từ Moly CSCA`,
      content: bodyHtml,
      footerNote: 'Đồng hành cùng bạn trên hành trình CSCA · Moly CSCA',
    });
  }

  escapeHtml(value) {
    return String(value || '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  frontendUrl(path = '') {
    const base = getPrimaryFrontendUrl();
    return `${base}${path}`;
  }

  formatMoney(amount) {
    return `${new Intl.NumberFormat('vi-VN').format(Number(amount || 0))}đ`;
  }

  formatDate(value) {
    if (!value) return 'Chưa xác định';
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) return 'Chưa xác định';
    return date.toLocaleDateString('vi-VN', { day: '2-digit', month: 'long', year: 'numeric' });
  }

  button(label, href) {
    return `
      <div style="margin:24px 0 4px">
        <a href="${this.escapeHtml(href)}" style="display:inline-block;padding:11px 20px;background:#111827;color:#ffffff;font-weight:600;border-radius:7px;text-decoration:none;font-size:14px;line-height:1.2">
          ${this.escapeHtml(label)}
        </a>
      </div>`;
  }

  infoRows(rows) {
    return `
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="width:100%;border-collapse:separate;border-spacing:0;margin:20px 0;border:1px solid #e4e4e7;border-radius:8px;overflow:hidden;background:#ffffff">
        ${rows.map((row, index) => `
          <tr>
            <td style="padding:11px 16px;color:#71717a;font-size:13px;line-height:1.5;border-bottom:${index === rows.length - 1 ? '0' : '1px solid #f4f4f5'}">${this.escapeHtml(row.label)}</td>
            <td style="padding:11px 16px;text-align:right;color:#111827;font-size:13px;line-height:1.5;font-weight:600;border-bottom:${index === rows.length - 1 ? '0' : '1px solid #f4f4f5'}">${row.valueHtml || this.escapeHtml(row.value)}</td>
          </tr>
        `).join('')}
      </table>`;
  }

  checklist(items) {
    return `
      <div style="background:#fafafa;border:1px solid #e4e4e7;border-radius:8px;padding:16px 18px;margin:20px 0">
        <table role="presentation" width="100%" cellpadding="0" cellspacing="0">
          ${items.map((item, index) => {
            const content = item && typeof item === 'object' && typeof item.html === 'string'
              ? item.html
              : this.escapeHtml(item);
            return `
            <tr>
              <td valign="top" style="width:18px;padding:0 8px ${index === items.length - 1 ? '0' : '10px'} 0;color:#71717a;font-size:14px;line-height:1.6">•</td>
              <td valign="top" style="padding:0 0 ${index === items.length - 1 ? '0' : '10px'};color:#3f3f46;font-size:14px;line-height:1.6">${content}</td>
            </tr>
          `;
          }).join('')}
        </table>
      </div>`;
  }

  callout(html) {
    return `
      <div style="background:#fafafa;border:1px solid #e4e4e7;border-radius:8px;padding:14px 16px;margin:20px 0;color:#52525b;font-size:13px;line-height:1.6">
        ${html}
      </div>`;
  }

  linkBox(url) {
    return `
      <p style="margin:20px 0 8px;color:#71717a;font-size:13px;line-height:1.5">Nếu nút không hoạt động, hãy sao chép đường dẫn sau vào trình duyệt:</p>
      <div style="word-break:break-all;background:#fafafa;border:1px solid #e4e4e7;border-radius:6px;padding:10px 12px;color:#52525b;font-size:12px;line-height:1.5">
        ${this.escapeHtml(url)}
      </div>`;
  }

  heroCard({ title, subtitle }) {
    return `
      <div style="margin:0 0 20px">
        <h1 style="margin:0;color:#111827;font-size:21px;line-height:1.35;font-weight:700;letter-spacing:-0.015em">${this.escapeHtml(title)}</h1>
        ${subtitle ? `<p style="margin:6px 0 0;color:#71717a;font-size:14px;line-height:1.55">${this.escapeHtml(subtitle)}</p>` : ''}
      </div>`;
  }

  _wrapper({ title, category = '', preheader = '', content, footerNote = '' }) {
    const safeTitle = this.escapeHtml(title);
    const safeCategory = category ? this.escapeHtml(category) : '';
    const safePreheader = this.escapeHtml(preheader || title);
    const safeFooterNote = this.escapeHtml(
      footerNote || 'Email tự động từ Moly CSCA. Không chia sẻ mã OTP hoặc mật khẩu cho bất kỳ ai.'
    );

    return `<!DOCTYPE html>
<html lang="vi">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>${safeTitle}</title>
</head>
<body style="margin:0;padding:0;background:#f4f4f5;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,'Helvetica Neue',Arial,sans-serif;color:#111827">
  <div style="display:none;max-height:0;overflow:hidden;opacity:0;color:transparent">${safePreheader}</div>
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="width:100%;background:#f4f4f5;padding:32px 16px">
    <tr>
      <td align="center">
        <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="width:100%;max-width:580px;background:#ffffff;border:1px solid #e4e4e7;border-radius:10px;overflow:hidden">
          <tr>
            <td style="padding:20px 32px;border-bottom:1px solid #f4f4f5">
              <table role="presentation" width="100%" cellpadding="0" cellspacing="0">
                <tr>
                  <td style="font-size:14px;font-weight:700;letter-spacing:0.04em;color:#111827">Moly CSCA</td>
                  ${safeCategory ? `<td align="right" style="font-size:12px;font-weight:500;color:#71717a">${safeCategory}</td>` : ''}
                </tr>
              </table>
            </td>
          </tr>
          <tr>
            <td style="padding:32px 32px 28px;font-size:15px;line-height:1.65;color:#3f3f46">
              ${content}
            </td>
          </tr>
          <tr>
            <td style="padding:18px 32px;background:#fafafa;border-top:1px solid #f4f4f5">
              <p style="margin:0 0 4px;color:#71717a;font-size:12px;line-height:1.5">${safeFooterNote}</p>
              <p style="margin:0;color:#a1a1aa;font-size:12px">© 2026 Moly CSCA</p>
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;
  }

  async sendContactMessage({ to, name, email, phone, subject, message }) {
    if (!this.apiKey) {
      throw new Error('BREVO_API_KEY not configured');
    }

    const safeEmail = this.escapeHtml(email);
    const safeMessage = this.escapeHtml(message).replace(/\n/g, '<br>');

    const html = this._wrapper({
      title: 'Tin nhắn liên hệ mới',
      category: 'Liên hệ',
      preheader: 'Có tin nhắn liên hệ mới từ website Moly CSCA.',
      content: `
        ${this.heroCard({ title: 'Tin nhắn liên hệ mới', subtitle: 'Gửi từ biểu mẫu liên hệ trên website Moly CSCA.' })}
        ${this.infoRows([
          { label: 'Họ tên', value: name },
          { label: 'Email', valueHtml: `<a href="mailto:${safeEmail}" style="color:#111827;text-decoration:underline;font-weight:600">${safeEmail}</a>` },
          { label: 'Điện thoại', value: phone || 'Không cung cấp' },
          { label: 'Chủ đề', value: subject || 'Liên hệ từ website' },
        ])}
        <div style="background:#fafafa;border:1px solid #e4e4e7;border-radius:8px;padding:16px;color:#3f3f46;font-size:14px;line-height:1.65">${safeMessage}</div>`,
    });

    const response = await this.client.post('/smtp/email', {
      sender: { email: this.senderEmail, name: this.senderName },
      to: [{ email: to }],
      replyTo: { email, name },
      subject: `[Moly CSCA] ${subject || 'Tin nhắn liên hệ mới'}`,
      htmlContent: html,
      textContent: [
        `Họ tên: ${name}`,
        `Email: ${email}`,
        `Điện thoại: ${phone || 'Không cung cấp'}`,
        `Chủ đề: ${subject || 'Liên hệ từ website'}`,
        '',
        message,
      ].join('\n'),
    });

    return response.data;
  }

  async sendReportThanks({ email, subject, message }) {
    return this._send({
      to: email,
      subject,
      text: message,
      throwOnError: true,
      html: this._wrapper({
        title: 'Cảm ơn bạn 💌',
        category: 'Phản hồi từ Moly CSCA',
        preheader: subject,
        content: `<div style="font-size:16px;line-height:1.75;color:#334155;overflow-wrap:anywhere">${this.escapeHtml(message).replace(/\r?\n/g, '<br>')}</div>`,
      }),
    });
  }

  async sendWelcomeEmail(email, name) {
    const displayName = name || 'bạn';
    const homeUrl = this.frontendUrl();
    const content = `
      ${this.heroCard({ title: 'Chào mừng đến với Moly CSCA', subtitle: `Xin chào ${displayName}, tài khoản của bạn đã sẵn sàng.` })}
      <p style="margin:0 0 16px;color:#3f3f46">Từ bây giờ bạn có thể truy cập đầy đủ các công cụ ôn thi CSCA trên nền tảng:</p>
      ${this.checklist([
        'Làm đề mô phỏng CSCA và xem lại lỗi sai sau mỗi bài.',
        'Học từ vựng, lý thuyết và công thức theo từng môn.',
        'Theo dõi tiến độ, lịch sử làm bài và bảng xếp hạng.',
        'Sử dụng xu tích lũy để giảm giá đơn hàng hoặc mở lượt phân tích AI.',
      ])}
      ${this.callout('<strong>Gợi ý:</strong> Bạn có thể làm một đề ngắn trước để hệ thống ghi nhận năng lực và gợi ý lộ trình phù hợp.')}
      ${this.button('Bắt đầu học', homeUrl)}`;

    return this._send({
      to: email,
      subject: 'Chào mừng đến với Moly CSCA',
      text: `Xin chào ${displayName},\n\nChào mừng bạn đến với Moly CSCA. Tài khoản của bạn đã sẵn sàng.\nBắt đầu học ngay tại: ${homeUrl}`,
      html: this._wrapper({
        title: 'Chào mừng đến với Moly CSCA',
        category: 'Tài khoản',
        preheader: 'Tài khoản Moly CSCA của bạn đã sẵn sàng.',
        content,
      }),
    });
  }

  async sendVerificationEmail(email, name, verifyUrl) {
    const displayName = name || 'bạn';
    const content = `
      ${this.heroCard({ title: 'Xác nhận địa chỉ email', subtitle: `Xin chào ${displayName}, vui lòng xác nhận email để hoàn tất đăng ký.` })}
      <p style="margin:0 0 4px;color:#3f3f46">Nhấn nút bên dưới để xác nhận địa chỉ email cho tài khoản Moly CSCA của bạn.</p>
      ${this.button('Xác nhận email', verifyUrl)}
      ${this.linkBox(verifyUrl)}
      ${this.callout('Liên kết có hiệu lực trong <strong>24 giờ</strong>. Nếu bạn không thực hiện đăng ký này, bạn có thể bỏ qua email.')}`;

    return this._send({
      to: email,
      subject: 'Xác nhận email tài khoản - Moly CSCA',
      account: 'critical',
      throwOnError: true,
      bypassSuppression: true,
      text: [
        `Xin chào ${displayName},`,
        '',
        'Vui lòng xác nhận địa chỉ email cho tài khoản Moly CSCA của bạn qua đường dẫn sau (hiệu lực 24 giờ):',
        verifyUrl,
        '',
        'Nếu bạn không thực hiện đăng ký này, bạn có thể bỏ qua email.',
      ].join('\n'),
      html: this._wrapper({
        title: 'Xác nhận email',
        category: 'Xác thực',
        preheader: 'Xác nhận địa chỉ email để hoàn tất tài khoản Moly CSCA.',
        content,
      }),
    });
  }

  async sendVideoRightsEmail({ email, name, action, packageName, videoExpiresAt, vipExpiresAt, combo }) {
    const safeName = this.escapeHtml(name || 'bạn');
    const safePackageName = this.escapeHtml(packageName || 'Gói video');
    const end = value => value ? new Date(value).toLocaleString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh' }) : 'Không giới hạn';
    const isGranted = action === 'granted';
    const lines = [
      `Xin chào ${name || 'bạn'},`,
      `${isGranted ? 'Bạn được cấp' : 'Đã thu hồi nguồn quyền'}: ${packageName}.`,
      ...(isGranted
        ? [`Hạn video: ${end(videoExpiresAt)}.`, ...(combo ? [`Hạn quyền VIP: ${end(vipExpiresAt)}.`] : [])]
        : ['Các nguồn quyền khác còn hiệu lực và tiến độ học của bạn được giữ lại.']),
      'Bạn có thể kiểm tra chi tiết tại mục Gói video của tôi.',
    ];

    const rows = isGranted
      ? [
          { label: 'Trạng thái', value: 'Đã cấp quyền truy cập' },
          { label: 'Gói khóa học', value: packageName || 'Gói video' },
          { label: 'Hạn video', value: end(videoExpiresAt) },
          ...(combo ? [{ label: 'Hạn quyền VIP', value: end(vipExpiresAt) }] : []),
        ]
      : [
          { label: 'Trạng thái', value: 'Đã thu hồi nguồn quyền' },
          { label: 'Gói khóa học', value: packageName || 'Gói video' },
        ];

    const content = `
      ${this.heroCard({
        title: 'Cập nhật quyền học video',
        subtitle: `Xin chào ${name || 'bạn'}, quyền truy cập khóa học của bạn vừa được cập nhật.`,
      })}
      ${this.infoRows(rows)}
      <p style="margin:0 0 4px;color:#3f3f46">
        ${isGranted
          ? `Bạn đã được cấp quyền truy cập <strong>${safePackageName}</strong>. Bạn có thể kiểm tra chi tiết tại mục Gói video của tôi.`
          : 'Các nguồn quyền khác còn hiệu lực và toàn bộ tiến độ học của bạn vẫn được giữ nguyên.'}
      </p>
      ${this.button('Xem khóa học của tôi', this.frontendUrl('/khoa-hoc'))}`;

    return this._send({
      to: email,
      subject: 'Cập nhật quyền học video - Moly CSCA',
      html: this._wrapper({
        title: 'Cập nhật quyền học video',
        category: 'Khóa học',
        preheader: `Cập nhật quyền truy cập ${packageName || 'khóa học video'}.`,
        content,
      }),
      text: lines.join('\n'),
      account: 'critical',
      throwOnError: true,
    });
  }

  async sendVideoPurchaseEmail({ email, name, order }) {
    const label = order?.type === 'combo' ? 'Combo gói và video' : 'Gói video';
    const formatExpiry = value => (value ? new Date(value).toLocaleString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh' }) : 'Không giới hạn');
    const safeName = this.escapeHtml(name || 'bạn');
    const packageName = order?.snapshot?.name || order?.snapshot?.video?.name || 'Khóa học video CSCA';
    const videoName = order?.snapshot?.video?.name || packageName;
    const videoEnd = formatExpiry(order?.rights?.videoExpiresAt);
    const amountNum = Number(order?.amount || 0);
    const amountDisplay = `${amountNum.toLocaleString('vi-VN')} đ`;
    const vipEnd = order?.snapshot?.vip ? formatExpiry(order?.rights?.vipExpiresAt) : null;
    const courseSlug = order?.snapshot?.courseSlug || null;
    const ctaUrl = courseSlug ? this.frontendUrl(`/khoa-hoc/${encodeURIComponent(courseSlug)}`) : this.frontendUrl('/khoa-hoc');

    const rows = [
      { label: 'Sản phẩm', value: `${label}: ${packageName}` },
      { label: 'Mã đơn hàng', value: order?.orderId || '—' },
      { label: 'Quyền video', value: `${videoName} · Hạn: ${videoEnd}` },
      ...(order?.snapshot?.vip ? [{ label: 'Quyền gói VIP', value: `${order.snapshot.vip.name} · Hạn: ${vipEnd}` }] : []),
      { label: 'Số tiền thanh toán', valueHtml: `<span style="font-size:15px;font-weight:700;color:#111827">${this.escapeHtml(amountDisplay)}</span>` },
    ];

    const content = `
      ${this.heroCard({
        title: `Xác nhận thanh toán ${label}`,
        subtitle: `Xin chào ${name || 'bạn'}, đơn hàng của bạn đã được kích hoạt.`,
      })}
      ${this.infoRows(rows)}
      ${this.callout('Quyền học đã được mở khóa. Bạn có thể truy cập mục <strong>Khóa học của tôi</strong> trên Moly CSCA để bắt đầu học.')}
      ${this.button('Vào học ngay', ctaUrl)}`;

    const textLines = [
      `Xin chào ${name || 'bạn'},`,
      `${label}: ${packageName}`,
      `Mã đơn: ${order?.orderId || ''}`,
      `Số tiền: ${amountNum.toLocaleString('vi-VN')} VND`,
      `Quyền video: ${videoName}. Hết hạn: ${videoEnd}.`,
      ...(order?.snapshot?.vip ? [`Quyền gói: ${order.snapshot.vip.name}. Hết hạn: ${vipEnd}.`] : []),
      `Vào mục Khóa học của tôi để tiếp tục học: ${ctaUrl}`,
    ];

    return this._send({
      to: email,
      subject: `Xác nhận thanh toán ${label} - Moly CSCA`,
      html: this._wrapper({
        title: `Xác nhận ${label}`,
        category: 'Thanh toán',
        preheader: `Thanh toán ${packageName} thành công (${amountDisplay}).`,
        content,
      }),
      text: textLines.join('\n'),
      account: 'critical',
      throwOnError: true,
    });
  }

  async sendPaymentConfirmation({ email, name, packageName, amount, durationDays, transactionCode, method }) {
    const methodLabel = {
      momo: 'MoMo',
      vnpay: 'VNPay',
      bank_transfer: 'Chuyển khoản ngân hàng',
      coupon_free: 'Ưu đãi / xu',
      manual: 'Kích hoạt thủ công',
    }[method] || method || 'Không xác định';

    const content = `
      ${this.heroCard({ title: 'Thanh toán thành công', subtitle: `Xin chào ${name || 'bạn'}, giao dịch của bạn đã được xác nhận.` })}
      ${this.infoRows([
        { label: 'Gói dịch vụ', value: packageName },
        { label: 'Thời hạn', value: `${durationDays} ngày` },
        { label: 'Phương thức', value: methodLabel },
        { label: 'Mã giao dịch', value: transactionCode },
        { label: 'Số tiền', valueHtml: `<span style="font-size:15px;font-weight:700;color:#111827">${this.formatMoney(amount)}</span>` },
      ])}
      ${this.callout('Gói dịch vụ đã được kích hoạt trên tài khoản của bạn.')}
      ${this.button('Truy cập Moly CSCA', this.frontendUrl())}`;

    return this._send({
      to: email,
      subject: `Xác nhận thanh toán - ${packageName}`,
      html: this._wrapper({
        title: 'Xác nhận thanh toán',
        category: 'Thanh toán',
        preheader: `Thanh toán gói ${packageName} đã thành công.`,
        content,
      }),
    });
  }

  async sendOtpEmail({ email, name, otp, reason }) {
    const displayName = name || 'bạn';
    const safeOtp = this.escapeHtml(otp);
    const reasonLabel = reason === 'login' ? 'đăng nhập' : reason === 'password_change' ? 'đổi mật khẩu' : 'xác thực';
    const content = `
      ${this.heroCard({ title: 'Mã xác thực tài khoản', subtitle: `Xin chào ${displayName}, chúng tôi vừa nhận được yêu cầu ${reasonLabel}.` })}
      <p style="margin:0 0 4px;color:#3f3f46">Nhập mã xác thực dưới đây để tiếp tục:</p>
      <div style="background:#fafafa;border:1px solid #e4e4e7;border-radius:8px;padding:22px 20px;text-align:center;margin:20px 0">
        <p style="margin:0;font-size:32px;line-height:1;font-weight:700;letter-spacing:8px;color:#111827;font-family:'SFMono-Regular',Consolas,Monaco,monospace">${safeOtp}</p>
        <p style="margin:10px 0 0;color:#71717a;font-size:12px">Mã có hiệu lực trong 5 phút.</p>
      </div>
      ${this.callout('Không chia sẻ mã xác thực này cho bất kỳ ai. Đội ngũ Moly CSCA không bao giờ yêu cầu bạn cung cấp OTP qua tin nhắn hay điện thoại.')}`;

    const text = [
      `Xin chào ${displayName},`,
      '',
      `Mã xác thực cho yêu cầu ${reasonLabel} tài khoản Moly CSCA của bạn là: ${otp}`,
      'Mã có hiệu lực trong 5 phút.',
      '',
      'Không chia sẻ mã xác thực này cho bất kỳ ai.',
    ].join('\n');

    return this._send({
      to: email,
      subject: 'Mã xác thực Moly CSCA',
      account: 'critical',
      throwOnError: true,
      bypassSuppression: true,
      text,
      html: this._wrapper({
        title: 'Mã xác thực Moly CSCA',
        category: 'Bảo mật',
        preheader: 'Mã xác thực tài khoản Moly CSCA có hiệu lực trong 5 phút.',
        content,
      }),
    });
  }

  async sendPasswordResetEmail(email, resetUrl) {
    const content = `
      ${this.heroCard({ title: 'Đặt lại mật khẩu', subtitle: 'Bạn vừa yêu cầu tạo mật khẩu mới cho tài khoản Moly CSCA.' })}
      <p style="margin:0 0 4px;color:#3f3f46">Nhấn nút bên dưới để đặt lại mật khẩu của bạn.</p>
      ${this.button('Đặt lại mật khẩu', resetUrl)}
      ${this.linkBox(resetUrl)}
      ${this.callout('Liên kết chỉ có hiệu lực trong <strong>15 phút</strong>. Nếu bạn không gửi yêu cầu này, hãy bỏ qua email và kiểm tra lại bảo mật tài khoản.')}`;

    const text = [
      'Bạn vừa yêu cầu đặt lại mật khẩu cho tài khoản Moly CSCA.',
      '',
      'Mở đường dẫn sau để tạo mật khẩu mới (hiệu lực 15 phút):',
      resetUrl,
      '',
      'Nếu bạn không gửi yêu cầu này, hãy bỏ qua email và kiểm tra lại bảo mật tài khoản.',
    ].join('\n');

    return this._send({
      to: email,
      subject: 'Đặt lại mật khẩu - Moly CSCA',
      account: 'critical',
      throwOnError: true,
      bypassSuppression: true,
      text,
      html: this._wrapper({
        title: 'Đặt lại mật khẩu',
        category: 'Bảo mật',
        preheader: 'Liên kết đặt lại mật khẩu có hiệu lực trong 15 phút.',
        content,
      }),
    });
  }

  async sendVipExpirationReminder({ email, name, daysLeft, expiresAt }) {
    const safeName = this.escapeHtml(name || 'bạn');
    const formattedDate = this.formatDate(expiresAt);
    const renewUrl = this.frontendUrl('/vip');
    const content = `
      ${this.heroCard({ title: `Gói của bạn sắp hết hạn sau ${daysLeft} ngày`, subtitle: `Ngày hết hạn dự kiến: ${formattedDate}.` })}
      <p style="margin:0 0 16px;color:#3f3f46">Chào ${safeName}, bạn có thể gia hạn sớm để duy trì liền mạch quá trình ôn tập:</p>
      ${this.checklist([
        'Giữ nguyên quyền truy cập đề thi và tài liệu theo gói.',
        'Tiếp tục xem lịch sử làm bài, lời giải và phân tích chi tiết.',
        'Không bị gián đoạn lộ trình luyện thi hiện tại.',
      ])}
      ${this.callout('Thời hạn gia hạn mới sẽ được cộng nối tiếp, không làm mất số ngày còn lại.')}
      ${this.button('Gia hạn ngay', renewUrl)}`;

    const text = [
      `Chào ${name || 'bạn'},`,
      `Gói Moly CSCA của bạn sắp hết hạn sau ${daysLeft} ngày (dự kiến: ${formattedDate}).`,
      `Gia hạn sớm tại: ${renewUrl}`,
    ].join('\n');

    return this._send({
      to: email,
      subject: `Gói Moly CSCA sắp hết hạn (còn ${daysLeft} ngày)`,
      account: 'critical',
      text,
      html: this._wrapper({
        title: 'Thông báo gia hạn gói',
        category: 'Gói học',
        preheader: `Gói của bạn còn ${daysLeft} ngày trước khi hết hạn.`,
        content,
      }),
    });
  }

  async sendVipActivatedEmail({ email, name, packageName, durationDays, expiresAt }) {
    const displayName = name || 'bạn';
    const pkgLabel = packageName || 'Gói VIP Moly CSCA';
    const formattedDate = expiresAt ? this.formatDate(expiresAt) : 'Không giới hạn';
    const homeUrl = this.frontendUrl();
    const content = `
      ${this.heroCard({ title: 'Nâng cấp gói thành công', subtitle: `Xin chào ${displayName}, bạn đã kích hoạt ${pkgLabel}.` })}
      ${this.infoRows([
        { label: 'Gói', value: pkgLabel },
        { label: 'Thời hạn', value: `${durationDays} ngày` },
        { label: 'Hết hạn', value: formattedDate },
      ])}
      ${this.checklist([
        'Truy cập đầy đủ đề thi và tài liệu theo phạm vi gói.',
        'Phân tích kết quả và gợi ý ôn tập từ AI.',
        'Xem lại toàn bộ lịch sử làm bài, lời giải và thống kê tiến độ.',
      ])}
      ${this.button('Bắt đầu học', homeUrl)}`;

    const text = [
      `Xin chào ${displayName},`,
      '',
      `Gói ${pkgLabel} đã được kích hoạt trên tài khoản Moly CSCA của bạn.`,
      `Thời hạn: ${durationDays} ngày`,
      `Hết hạn: ${formattedDate}`,
      '',
      `Bắt đầu học tại: ${homeUrl}`,
    ].join('\n');

    return this._send({
      to: email,
      subject: `Đã kích hoạt ${pkgLabel} - Moly CSCA`,
      account: 'critical',
      text,
      html: this._wrapper({
        title: 'Gói đã kích hoạt',
        category: 'Gói học',
        preheader: `Gói ${pkgLabel} đã được kích hoạt trên tài khoản của bạn.`,
        content,
      }),
    });
  }

  async sendVipPendingInviteEmail({ email, name, packageName, durationDays, subjectLabels = [], expiresAt = null }) {
    const displayName = name || 'bạn';
    const pkgLabel = packageName || 'Gói VIP Moly CSCA';
    const subjectText = Array.isArray(subjectLabels) && subjectLabels.length > 0
      ? subjectLabels.join(', ')
      : 'Toàn bộ môn theo gói';
    const durationText = expiresAt
      ? `Đến ${this.formatDate(expiresAt)}`
      : `${durationDays} ngày kể từ lúc kích hoạt`;
    const registerUrl = this.frontendUrl('/register');
    const rows = [
      { label: 'Gói được cấp sẵn', value: pkgLabel },
      { label: 'Phạm vi môn học', value: subjectText },
      { label: 'Thời hạn', value: durationText },
      { label: 'Email nhận quyền', value: email },
    ];
    const content = `
      ${this.heroCard({
        title: 'Bạn có gói VIP chờ kích hoạt',
        subtitle: `Xin chào ${displayName}, Moly CSCA đã cấp sẵn ${pkgLabel} cho email của bạn.`,
      })}
      ${this.infoRows(rows)}
      ${this.checklist([
        { html: `Đăng ký hoặc đăng nhập Moly CSCA bằng đúng email <strong>${this.escapeHtml(email)}</strong> (Email/Mật khẩu kèm xác minh email hoặc đăng nhập Google).` },
        'Quyền lợi VIP sẽ tự động kích hoạt ngay sau khi email của bạn được xác minh.',
        'Toàn bộ đề thi, tài liệu và từ vựng thuộc phạm vi gói sẽ được mở ngay.',
      ])}
      ${this.button('Đăng ký / Đăng nhập nhận VIP', registerUrl)}`;

    const text = [
      `Xin chào ${displayName},`,
      '',
      `Moly CSCA đã cấp sẵn ${pkgLabel} cho email ${email}.`,
      `Phạm vi môn học: ${subjectText}`,
      `Thời hạn: ${durationText}`,
      '',
      `Đăng ký hoặc đăng nhập bằng đúng email ${email} (Email/Mật khẩu kèm xác minh email hoặc Google) để kích hoạt VIP tại:`,
      registerUrl,
    ].join('\n');

    return this._send({
      to: email,
      subject: `Mời nhận ${pkgLabel} đã cấp sẵn - Moly CSCA`,
      account: 'critical',
      text,
      html: this._wrapper({
        title: 'Gói VIP chờ kích hoạt',
        category: 'Gói học',
        preheader: `Đăng ký hoặc đăng nhập Moly CSCA bằng ${email} để nhận ngay ${pkgLabel}.`,
        content,
      }),
    });
  }

  async sendVipExpiredEmail({ email, name, expiredAt }) {
    const safeName = this.escapeHtml(name || 'bạn');
    const formattedDate = this.formatDate(expiredAt);
    const content = `
      ${this.heroCard({ title: 'Gói dịch vụ đã hết hạn', subtitle: `Thời điểm hết hạn: ${formattedDate}.` })}
      <p style="margin:0 0 16px;color:#3f3f46">Chào ${safeName}, quyền lợi gói trả phí của bạn đã tạm dừng. Toàn bộ dữ liệu học tập của bạn vẫn được bảo toàn:</p>
      ${this.checklist([
        'Tài khoản và hồ sơ học tập vẫn được lưu giữ nguyên vẹn.',
        'Lịch sử làm bài, điểm số và thống kê vẫn có thể xem lại.',
        'Bạn vẫn tiếp tục sử dụng được các nội dung miễn phí trên hệ thống.',
      ])}
      ${this.callout('Bạn có thể gia hạn bất cứ lúc nào khi cần mở lại toàn bộ quyền lợi ôn thi.')}
      ${this.button('Xem các gói hiện có', this.frontendUrl('/vip'))}`;

    return this._send({
      to: email,
      subject: 'Thông báo gói Moly CSCA đã hết hạn',
      account: 'critical',
      html: this._wrapper({
        title: 'Gói dịch vụ đã hết hạn',
        category: 'Gói học',
        preheader: 'Gói trả phí đã hết hạn, dữ liệu học tập vẫn được giữ nguyên.',
        content,
      }),
    });
  }

  async sendSecurityAlert({ email, name, event, ip, location, device, time }) {
    const displayName = name || 'bạn';
    const eventLabel = {
      login: 'Có yêu cầu đăng nhập từ thiết bị mới',
      device_replaced: 'Một thiết bị đăng nhập vừa được thay thế',
      password_change: 'Mật khẩu vừa được thay đổi',
      suspicious: 'Hoạt động đáng ngờ',
    }[event] || 'Thông báo bảo mật';

    const content = `
      ${this.heroCard({ title: eventLabel, subtitle: `Xin chào ${displayName}, hệ thống ghi nhận hoạt động mới trên tài khoản của bạn.` })}
      ${this.infoRows([
        { label: 'Thời gian', value: time || 'Không xác định' },
        { label: 'Địa chỉ IP', value: ip || 'Không xác định' },
        { label: 'Vị trí', value: location || 'Không xác định' },
        { label: 'Thiết bị', value: device || 'Không xác định' },
      ])}
      ${this.callout(event === 'login'
        ? 'Nếu đây là thao tác của bạn, bạn có thể bỏ qua email này. Nếu không phải bạn, vui lòng đổi mật khẩu ngay.'
        : '<strong>Nếu không phải bạn thực hiện</strong>, hãy đổi mật khẩu ngay và kiểm tra lại các thiết bị đăng nhập.')}
      ${this.button('Kiểm tra tài khoản', this.frontendUrl('/profile'))}`;

    return this._send({
      to: email,
      subject: `[Moly CSCA] ${eventLabel}`,
      html: this._wrapper({
        title: 'Thông báo bảo mật',
        category: 'Bảo mật',
        preheader: eventLabel,
        content,
      }),
    });
  }

  async sendQaReplyEmail({ email, name, ticketId, preview, advisorName, ticketUrl: customTicketUrl }) {
    const safeAdvisor = this.escapeHtml(advisorName || 'cố vấn Moly CSCA');
    const ticketUrl = customTicketUrl || this.frontendUrl(`/hoi-dap/${ticketId}`);
    const previewText = preview
      ? this.escapeHtml(`${preview.substring(0, 150)}${preview.length > 150 ? '...' : ''}`)
      : 'Cố vấn đã gửi phản hồi mới cho bạn.';

    const content = `
      ${this.heroCard({ title: 'Phản hồi mới từ cố vấn', subtitle: `Xin chào ${name || 'bạn'}, câu hỏi của bạn trong mục Hỏi Đáp 1-1 đã có cập nhật.` })}
      <p style="margin:0 0 16px;color:#3f3f46"><strong>${safeAdvisor}</strong> vừa gửi phản hồi:</p>
      <div style="background:#fafafa;border:1px solid #e4e4e7;border-radius:8px;padding:16px;margin:0 0 20px;color:#3f3f46;font-size:14px;line-height:1.65">
        “${previewText}”
      </div>
      ${this.callout('Bạn có thể mở chi tiết câu trả lời hoặc đặt thêm câu hỏi tiếp theo ngay trong ticket.')}
      ${this.button('Xem câu trả lời', ticketUrl)}`;

    return this._send({
      to: email,
      subject: 'Phản hồi mới từ cố vấn - Moly CSCA',
      html: this._wrapper({
        title: 'Phản hồi mới từ cố vấn',
        category: 'Hỗ trợ',
        preheader: 'Câu hỏi Hỏi Đáp 1-1 của bạn có phản hồi mới.',
        content,
      }),
    });
  }

  async sendSeoBlogReviewNotification({ email, post, quality, cannibalization, dryRun = false }) {
    const recipient = String(email || process.env.SEO_BLOG_NOTIFY_EMAIL || 'ducanhle28072003@gmail.com').trim();
    const rawTitle = post?.title || '(Chưa có tiêu đề)';
    const rawKeyword = post?.primary_keyword || '';
    const rawCategory = post?.category || 'Luyện thi CSCA';
    const rawSlug = post?.slug || '';
    const rawMetaTitle = post?.meta_title || '';
    const rawMetaDesc = post?.meta_description || '';
    const safeExcerpt = this.escapeHtml(post?.excerpt || '');
    const rawModel = post?.generated_model || 'AI';
    const score = quality?.score ?? 0;
    const wordCount = quality?.wordCount ?? 0;
    const readTime = post?.read_time || quality?.readTime || 1;
    const faqCount = quality?.faqCount ?? 0;
    const passed = Boolean(quality?.passed);
    const reviewUrl = post?.id
      ? this.frontendUrl(`/admin/seo-blog?postId=${post.id}`)
      : this.frontendUrl('/admin/seo-blog');
    const secondary = Array.isArray(post?.secondary_keywords) && post.secondary_keywords.length
      ? post.secondary_keywords.join(', ')
      : '—';

    const statusBadge = passed
      ? '<span style="display:inline-block;padding:4px 10px;border-radius:999px;background:#dcfce7;color:#166534;font-size:12px;font-weight:700">ĐẠT QUALITY GATE</span>'
      : '<span style="display:inline-block;padding:4px 10px;border-radius:999px;background:#fef3c7;color:#92400e;font-size:12px;font-weight:700">CẦN REVIEW KỸ TRƯỚC KHI ĐĂNG</span>';

    const coverBlock = post?.cover_image
      ? `<div style="margin:0 0 18px"><img src="${this.escapeHtml(post.cover_image)}" alt="${this.escapeHtml(post.cover_image_alt || post.title || '')}" style="width:100%;max-height:240px;object-fit:cover;border-radius:10px;border:1px solid #e4e4e7" /></div>`
      : '';

    const issuesList = (quality?.reasons || []).length
      ? `<div style="background:#fffbeb;border:1px solid #fde68a;border-radius:8px;padding:14px 16px;margin:0 0 18px;color:#92400e;font-size:13px;line-height:1.6">
          <strong>Điểm cần lưu ý trước khi nhấn đăng:</strong>
          <ul style="margin:8px 0 0;padding-left:18px">
            ${quality.reasons.map((item) => `<li>${this.escapeHtml(item)}</li>`).join('')}
          </ul>
        </div>`
      : '';

    const cannibalList = (cannibalization?.posts || []).length
      ? `<div style="background:#fef2f2;border:1px solid #fecaca;border-radius:8px;padding:14px 16px;margin:0 0 18px;color:#991b1b;font-size:13px;line-height:1.6">
          <strong>Bài viết có từ khóa gần giống (${cannibalization.posts.length}):</strong>
          <ul style="margin:8px 0 0;padding-left:18px">
            ${cannibalization.posts.slice(0, 4).map((item) => `<li>${this.escapeHtml(item.title)} (${Math.round((item.similarity || 0) * 100)}% · /blog/${this.escapeHtml(item.slug || '')})</li>`).join('')}
          </ul>
        </div>`
      : '';

    const content = `
      ${this.heroCard({
        title: `${dryRun ? '[DRY-RUN] ' : ''}Bài SEO mới đã sẵn sàng duyệt`,
        subtitle: rawTitle,
      })}
      <div style="margin:0 0 16px">${statusBadge}</div>
      ${coverBlock}
      ${this.infoRows([
        { label: 'Trạng thái bài', value: post?.status === 'draft' ? 'Bản nháp (chờ admin duyệt & nhấn đăng tay)' : (post?.status || 'draft') },
        { label: 'Chuyên mục', value: rawCategory },
        { label: 'Từ khóa chính', value: rawKeyword },
        { label: 'Từ khóa phụ', value: secondary },
        { label: 'Điểm SEO / Độ dài', value: `${score}/100 · ${wordCount} từ · ${readTime} phút đọc · ${faqCount} câu FAQ` },
        { label: 'Slug dự kiến', value: `/blog/${rawSlug}` },
        { label: 'SEO Title', value: `${rawMetaTitle} (${rawMetaTitle.length} ký tự)` },
        { label: 'Meta Description', value: `${rawMetaDesc} (${rawMetaDesc.length} ký tự)` },
        { label: 'Model AI', value: rawModel },
      ])}
      <div style="background:#fafafa;border:1px solid #e4e4e7;border-radius:8px;padding:14px 16px;margin:0 0 18px;color:#3f3f46;font-size:13px;line-height:1.65">
        <strong>Tóm tắt (Excerpt):</strong><br/>${safeExcerpt}
      </div>
      ${issuesList}
      ${cannibalList}
      ${this.callout('Bài đang ở trạng thái <strong>Bản nháp (draft)</strong>. Hãy mở trang Quản trị SEO Blog bên dưới để đọc lại nội dung, tinh chỉnh SEO title / meta / ảnh bìa nếu cần, rồi nhấn <strong>Đăng ngay</strong> hoặc <strong>Đặt lịch</strong>.')}
      ${this.button('Mở trang Admin để Review & Đăng bài', reviewUrl)}`;

    const subjectPrefix = dryRun ? '[DRY-RUN] ' : '';
    return this._send({
      to: recipient,
      subject: `${subjectPrefix}[SEO Blog · ${score}/100] Chờ duyệt: ${post?.title || post?.primary_keyword || 'Bài mới'}`,
      account: 'critical',
      html: this._wrapper({
        title: 'Bài SEO Blog mới chờ duyệt',
        category: 'SEO Blog Tự Động',
        preheader: `${score}/100 điểm SEO · ${wordCount} từ · Nhấn vào để review và đăng tay.`,
        content,
      }),
      text: `Bài SEO mới chờ duyệt: ${post?.title}\nTừ khóa: ${post?.primary_keyword}\nĐiểm SEO: ${score}/100 | ${wordCount} từ | ${readTime} phút đọc\nReview & đăng tại: ${reviewUrl}`,
    });
  }

  async sendSeoBlogErrorNotification({ email, errorMessage, context = '' }) {
    const recipient = String(email || process.env.SEO_BLOG_NOTIFY_EMAIL || 'ducanhle28072003@gmail.com').trim();
    const rawError = errorMessage || 'Lỗi không xác định';
    const rawContext = context || 'auto_seo_blog cron';
    const content = `
      ${this.heroCard({ title: 'Cron SEO Blog hôm nay gặp sự cố', subtitle: 'Hệ thống tự động tạo bài nháp SEO chưa hoàn tất được tác vụ.' })}
      ${this.infoRows([
        { label: 'Tác vụ', value: rawContext },
        { label: 'Chi tiết lỗi', value: rawError },
        { label: 'Thời gian', value: new Date().toLocaleString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh' }) },
      ])}
      ${this.callout('Vui lòng kiểm tra log của Railway Cron Service hoặc cấu hình AI/Database rồi chạy lại nếu cần.')}
      ${this.button('Mở trang Quản trị SEO Blog', this.frontendUrl('/admin/seo-blog'))}`;

    return this._send({
      to: recipient,
      subject: '[SEO Blog · LỖI] Không thể tạo bài nháp tự động hôm nay',
      account: 'critical',
      html: this._wrapper({
        title: 'Cảnh báo lỗi SEO Blog Cron',
        category: 'Hệ thống',
        preheader: rawError,
        content,
      }),
      text: `Cron SEO Blog gặp sự cố (${rawContext}): ${rawError}`,
    });
  }
}

module.exports = new EmailService();
