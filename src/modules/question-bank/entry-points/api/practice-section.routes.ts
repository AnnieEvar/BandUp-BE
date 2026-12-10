import { Router } from 'express';
import { parseInput } from '../../../../shared/validation/parse.js';
import {
  addGroup,
  changeSectionCover,
  changeSectionStatus,
  createSection,
  deleteSection,
  editSection,
  getSection,
  listSections,
  placeSection,
  reorderGroups,
  restoreSection,
} from '../../domain/practice-section.service.js';
import {
  coverBody,
  createSectionBody,
  editSectionBody,
  groupBody,
  groupOrderBody,
  listSectionsQuery,
  placementBody,
  sectionIdParams,
  statusBody,
} from './request-schemas.js';

export const practiceSectionRouter = Router();

practiceSectionRouter.post('/', async (req, res) => {
  const body = parseInput(createSectionBody, req.body);
  res.status(201).json(await createSection(body));
});

practiceSectionRouter.get('/', async (req, res) => {
  const { page, pageSize, ...filter } = parseInput(listSectionsQuery, req.query);
  res.json(await listSections(filter, page, pageSize));
});

practiceSectionRouter.get('/:sectionId', async (req, res) => {
  const { sectionId } = parseInput(sectionIdParams, req.params);
  res.json(await getSection(sectionId));
});

practiceSectionRouter.patch('/:sectionId', async (req, res) => {
  const { sectionId } = parseInput(sectionIdParams, req.params);
  const body = parseInput(editSectionBody, req.body);
  res.json(await editSection(sectionId, body));
});

practiceSectionRouter.put('/:sectionId/status', async (req, res) => {
  const { sectionId } = parseInput(sectionIdParams, req.params);
  const { status } = parseInput(statusBody, req.body);
  res.json(await changeSectionStatus(sectionId, status));
});

practiceSectionRouter.put('/:sectionId/placement', async (req, res) => {
  const { sectionId } = parseInput(sectionIdParams, req.params);
  const { practiceTestId } = parseInput(placementBody, req.body);
  res.json(await placeSection(sectionId, practiceTestId));
});

practiceSectionRouter.put('/:sectionId/group-order', async (req, res) => {
  const { sectionId } = parseInput(sectionIdParams, req.params);
  const { groupIds } = parseInput(groupOrderBody, req.body);
  res.json(await reorderGroups(sectionId, groupIds));
});

practiceSectionRouter.delete('/:sectionId', async (req, res) => {
  const { sectionId } = parseInput(sectionIdParams, req.params);
  await deleteSection(sectionId);
  res.status(204).end();
});

practiceSectionRouter.post('/:sectionId/restore', async (req, res) => {
  const { sectionId } = parseInput(sectionIdParams, req.params);
  res.json(await restoreSection(sectionId));
});

practiceSectionRouter.post('/:sectionId/groups', async (req, res) => {
  const { sectionId } = parseInput(sectionIdParams, req.params);
  const body = parseInput(groupBody, req.body);
  res.status(201).json(await addGroup(sectionId, body));
});

practiceSectionRouter.put('/:sectionId/cover', async (req, res) => {
  const { sectionId } = parseInput(sectionIdParams, req.params);
  const { coverImageUrl } = parseInput(coverBody, req.body);
  res.json(await changeSectionCover(sectionId, coverImageUrl));
});
