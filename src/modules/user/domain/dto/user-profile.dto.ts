export type UserRole = 'ADMIN' | 'TEACHER' | 'STUDENT';
export type UserStatus = 'ACTIVE' | 'DEACTIVATED';
export type TeacherStatus = 'NONE' | 'PENDING' | 'APPROVED' | 'REJECTED';

export type UserProfileDto = {
  id: string;
  email: string;
  displayName: string | null;
  avatarUrl: string | null;
  role: UserRole;
  status: UserStatus;
  teacherStatus: TeacherStatus | null;
  verified: boolean;
  createdAt: Date;
  updatedAt: Date;
};
