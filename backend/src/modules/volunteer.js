import { Router } from 'express';
import { sendSuccess } from '../http/responses.js';
import { validate } from '../http/validation.js';
import { requirePermission, requireRoles } from './authorization.js';
import { createBrowserSecurity, requireAuthentication } from './sessions.js';
import {
  applicationCreate, applicationQuery, assignmentCreate, assignmentQuery, opportunityCreate,
  opportunityEdit, opportunityQuery, opportunityTimes, pageQuery, reasonBody, recordParams, selfAssignmentQuery
} from './volunteer-input.js';
import {
  assignmentDetails, createVolunteerStore, eligibleAccount, listOwnVolunteerApplications, listPublicOpportunities, listVolunteerRecords,
  managementAssignmentDetails, opportunityDetails
} from './volunteer-store.js';

export function createVolunteerRoutes({ db, config, clock = () => new Date() }) {
  const router = Router();
  const browser = createBrowserSecurity(config);
  const requireUser = requireAuthentication(db, browser, clock);
  const self = [requireUser, requireRoles('Adopter'), requirePermission('volunteer:self')];
  const manage = [requireUser, requirePermission('volunteers:manage')];
  const store = createVolunteerStore(db, clock);
  const paths = {
    myApplications: '/me/volunteer-applications', myAssignments: '/me/volunteer-assignments',
    applications: '/staff/volunteer-applications', opportunities: '/staff/volunteer-opportunities',
    assignments: '/staff/volunteer-assignments'
  };

  router.use(['/volunteer-opportunities', ...Object.values(paths)], (_request, response, next) => {
    response.set('Cache-Control', 'no-store');
    next();
  });

  router.get('/volunteer-opportunities', validate({ query: pageQuery }), async (_request, response) => {
    sendSuccess(response, await listPublicOpportunities(db, response.locals.input.query, clock()));
  });

  function list(path, access, schema, load) {
    router.get(path, ...access, validate({ query: schema }), async (_request, response) => {
      const { auth, input } = response.locals;
      sendSuccess(response, await load(input.query, auth.user.id));
    });
  }

  list(paths.myApplications, self, applicationQuery.omit({ eligible: true }), (query, userId) =>
    listOwnVolunteerApplications(db, query, userId, clock));
  list(paths.applications, manage, applicationQuery, (query) =>
    listVolunteerRecords(db, db.volunteerApplication, query, {
      status: query.eligible ? 'Approved' : query.status,
      ...(query.eligible && { user: eligibleAccount })
    }));
  list(paths.opportunities, manage, opportunityQuery, (query) =>
    listVolunteerRecords(db, db.volunteerOpportunity, query, {
      status: query.status, ...(query.upcoming && { startsAt: { gt: clock() } })
    }, opportunityDetails, [{ startsAt: 'asc' }, { id: 'asc' }]));
  list(paths.myAssignments, self, selfAssignmentQuery, (query, userId) =>
    listVolunteerRecords(db, db.volunteerAssignment, query, { userId, status: query.status }, assignmentDetails,
      query.status === 'Scheduled' ? [{ opportunity: { startsAt: 'asc' } }, { id: 'asc' }] : undefined));
  list(paths.assignments, manage, assignmentQuery, (query) =>
    listVolunteerRecords(db, db.volunteerAssignment, query, {
      status: query.status, userId: query.userId, opportunityId: query.opportunityId
    }, managementAssignmentDetails));

  function mutation(method, path, access, schema, key, operation, status) {
    router[method](path, browser.requireCsrf, ...access, validate(schema), async (_request, response) => {
      const { auth, input } = response.locals;
      sendSuccess(response, { [key]: await operation(auth, input) }, status);
    });
  }

  function transition(path, action, access, needsReason, key, operation) {
    mutation('post', `${path}/:id/${action}`, access, {
      params: recordParams, ...(needsReason && { body: reasonBody })
    }, key, (auth, { params, body }) => operation(auth, params.id, body?.reason));
  }

  mutation('post', paths.myApplications, self, { body: applicationCreate }, 'application',
    (auth, { body }) => store.submit(auth, body), 201);
  transition(paths.myApplications, 'withdraw', self, false, 'application',
    (auth, id) => store.review(auth, id, 'Withdrawn'));
  for (const [action, status] of Object.entries({ approve: 'Approved', reject: 'Rejected', revoke: 'Revoked' })) {
    transition(paths.applications, action, manage, action !== 'approve', 'application',
      (auth, id, reason) => store.review(auth, id, status, reason));
  }

  mutation('post', paths.opportunities, manage, { body: opportunityCreate }, 'opportunity',
    (auth, { body }) => store.createOpportunity(auth, opportunityTimes(body)), 201);
  mutation('patch', `${paths.opportunities}/:id`, manage, { params: recordParams, body: opportunityEdit }, 'opportunity',
    (auth, { params, body }) => store.editOpportunity(auth, params.id, opportunityTimes(body)));
  for (const [action, status] of Object.entries({ publish: 'Published', close: 'Closed', cancel: 'Cancelled' })) {
    transition(paths.opportunities, action, manage, action === 'cancel', 'opportunity',
      (auth, id, reason) => store.changeOpportunity(auth, id, status, reason));
  }

  mutation('post', paths.assignments, manage, { body: assignmentCreate }, 'assignment',
    (auth, { body }) => store.assign(auth, body), 201);
  transition(paths.assignments, 'complete', manage, false, 'assignment',
    (auth, id) => store.changeAssignment(auth, id, false, 'Completed'));
  transition(paths.assignments, 'cancel', manage, true, 'assignment',
    (auth, id, reason) => store.changeAssignment(auth, id, false, 'Cancelled', reason));
  transition(paths.myAssignments, 'cancel', self, true, 'assignment',
    (auth, id, reason) => store.changeAssignment(auth, id, true, 'Cancelled', reason));
  return router;
}
