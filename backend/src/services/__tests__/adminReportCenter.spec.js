jest.mock('../../config/database', () => ({
  query: jest.fn(),
  pool: { connect: jest.fn() },
}));
jest.mock('../questionReportWorkflowService', () => ({
  resolve: jest.fn(),
  ignore: jest.fn(),
}));

jest.mock('../emailService', () => ({ sendReportThanks: jest.fn() }));
jest.mock('../../utils/auditLog', () => ({ log: jest.fn() }));
const emailService = require('../emailService');
const auditLog = require('../../utils/auditLog');
const db = require('../../config/database');
const questionReportWorkflow = require('../questionReportWorkflowService');
const controller = require('../../controllers/adminReportCenterController');

function responseMock() {
  return {
    status: jest.fn().mockReturnThis(),
    json: jest.fn().mockReturnThis(),
  };
}

describe('admin report center controller', () => {
  afterEach(() => jest.clearAllMocks());

  const mailRequest = {
    params: { source: 'question', id: '10' }, user: { id: 1 },
    body: { expectedEmail: 'student@example.com', subject: 'Cảm ơn 💌', message: 'Câu 7 · Đề A' },
  };

  test('sends only to the recorded reporter and logs the successful send', async () => {
    emailService.sendReportThanks.mockResolvedValueOnce({ sent: true, messageId: '<receipt@example.org>' });
    db.query.mockResolvedValueOnce({ rows: [{ reporter_email: 'student@example.com' }] });
    const res = responseMock();
    await controller.sendThankYou(mailRequest, res);
    expect(emailService.sendReportThanks).toHaveBeenCalledWith({
      email: 'student@example.com', subject: 'Cảm ơn 💌', message: 'Câu 7 · Đề A',
    });
    expect(auditLog.log).toHaveBeenCalledWith(expect.objectContaining({
      entityType: 'report_question', entityId: '10', afterData: { messageId: '<receipt@example.org>' },
    }));
    expect(res.json).toHaveBeenCalledWith({ success: true });
  });

  test('rejects a changed recipient', async () => {
    db.query.mockResolvedValueOnce({ rows: [{ reporter_email: 'different@example.com' }] });
    const res = responseMock();
    await controller.sendThankYou(mailRequest, res);
    expect(res.status).toHaveBeenCalledWith(409);
    expect(emailService.sendReportThanks).not.toHaveBeenCalled();
  });

  test('mail failure does not mark the report as thanked', async () => {
    db.query.mockResolvedValueOnce({ rows: [{ reporter_email: 'student@example.com' }] });
    emailService.sendReportThanks.mockRejectedValueOnce(new Error('unavailable'));
    const res = responseMock();
    await controller.sendThankYou(mailRequest, res);
    expect(res.status).toHaveBeenCalledWith(502);
    expect(auditLog.log).not.toHaveBeenCalled();
  });

  test('preserves counts per source and normalized status for the current search', async () => {
    const rows = [
      { source: 'question', status: 'pending', count: 1 },
      { source: 'question', status: 'resolved', count: 11 },
      { source: 'qa', status: 'closed', count: 2 },
    ];
    db.query.mockResolvedValueOnce({ rows });
    const res = responseMock();
    await controller.getSummary({ query: { search: '  #10 ' } }, res);
    expect(db.query).toHaveBeenCalledWith(expect.stringContaining('ILIKE'), ['#10']);
    expect(res.json.mock.calls[0][0].data).toMatchObject({ total: 14, pending: 1, counts: rows });
  });

  test('filters active work before paginating newest submissions first', async () => {
    db.query.mockResolvedValueOnce({ rows: [] });
    await controller.getItems({ query: { status: 'active', source: 'question', page: 2 } }, responseMock());
    const [sql, params] = db.query.mock.calls[0];
    expect(params).toEqual(['', 'question', 'active', 20, 20]);
    expect(sql).toContain("status IN ('pending', 'in_progress', 'escalated')");
    expect(sql).not.toContain('OR raw_status =');
    expect(sql).toMatch(/ORDER BY created_at DESC NULLS LAST, source_id DESC, source ASC\s+LIMIT/);
  });

  test('returns normalized paginated items', async () => {
    db.query.mockResolvedValue({
      rows: [{
        key: 'forum:12', source: 'forum', source_id: 12, type: 'message',
        status: 'pending', raw_status: 'pending', priority: 'high',
        title: 'Báo cáo tin nhắn', summary: 'Nội dung xấu', reporter_id: 2,
        reporter_name: 'A', reporter_email: 'a@example.com', target_type: 'message',
        target_id: 99, target_label: 'B', reference_url: null, assigned_to: null,
        created_at: new Date(), updated_at: new Date(), metadata: { messageId: 99 },
        total_count: 1,
      }],
    });
    const req = { query: { source: 'forum', page: '1', limit: '20' } };
    const res = responseMock();

    await controller.getItems(req, res);

    expect(res.json).toHaveBeenCalledWith(expect.objectContaining({
      success: true,
      data: [expect.objectContaining({
        key: 'forum:12',
        reporter: { id: 2, name: 'A', email: 'a@example.com' },
        target: { type: 'message', id: 99, label: 'B' },
      })],
      pagination: { page: 1, limit: 20, total: 1, totalPages: 1 },
    }));
  });

  test('resolves a forum item transactionally', async () => {
    const client = {
      query: jest.fn()
        .mockResolvedValueOnce({})
        .mockResolvedValueOnce({ rows: [{ id: 4, reporter_id: 7, reported_user_id: 8 }], rowCount: 1 })
        .mockResolvedValueOnce({})
        .mockResolvedValueOnce({}),
      release: jest.fn(),
    };
    db.pool.connect.mockResolvedValue(client);
    const req = {
      params: { source: 'forum', id: '4' },
      body: { action: 'resolve', note: 'Đã kiểm tra' },
      user: { id: 1 },
    };
    const res = responseMock();

    await controller.actionItem(req, res);

    expect(client.query).toHaveBeenNthCalledWith(1, 'BEGIN');
    expect(client.query).toHaveBeenLastCalledWith('COMMIT');
    expect(client.release).toHaveBeenCalled();
    expect(res.json).toHaveBeenCalledWith(expect.objectContaining({ success: true, affected: 1 }));
  });

  test('delegates question resolution without checking out a transaction client', async () => {
    questionReportWorkflow.resolve.mockResolvedValue({
      data: { id: 15, status: 'fixed' },
      resolvedCount: 2,
    });
    const req = {
      params: { source: 'question', id: '15' },
      body: { action: 'resolve', note: 'Đã sửa đáp án' },
      user: { id: 1, email: 'admin@example.com' },
    };
    const res = responseMock();

    await controller.actionItem(req, res);

    expect(questionReportWorkflow.resolve).toHaveBeenCalledWith(expect.objectContaining({
      id: 15,
      reason: 'Đã sửa đáp án',
    }));
    expect(db.pool.connect).not.toHaveBeenCalled();
    expect(res.json).toHaveBeenCalledWith(expect.objectContaining({ success: true, affected: 2 }));
  });
});
