export function communityGroupsAreDistinct(db) {
  const primaryId = db?.communityGroups?.primary?.id;
  const welcomeId = db?.communityGroups?.welcome?.id;
  return Boolean(primaryId && welcomeId && primaryId !== welcomeId);
}

export function conflictsWithOtherCommunityRole(db, role, jid) {
  const otherRole = role === 'primary' ? 'welcome' : 'primary';
  return Boolean(jid && db?.communityGroups?.[otherRole]?.id === jid);
}
