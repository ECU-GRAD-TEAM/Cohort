import React, { useEffect, useMemo, useState } from 'react';
import {
  BookOpen,
  Building2,
  CheckCircle2,
  Download,
  Plus,
  Search,
  Upload,
  UserPlus,
  Users,
} from 'lucide-react';
import { useCohort } from '../../context/CohortContext';
import { StatusBadge } from '../common/StatusBadge';
import { AdminSlideOver } from '../admin/AdminSlideOver';
import { parseCSV, validateRecord } from '../../utils/validation';
import { downloadSafeCsv } from '../../utils/exportCsv';

const ROLE_FILTER_OPTIONS = ['All', 'Student', 'Academic Staff', 'Administrator'];
const LIFECYCLE_OPTIONS = ['All', 'Active', 'Invited', 'Suspended', 'Graduated', 'Archived'];

const SAMPLE_CSV = `name,email,category,department,room
Dr. Nadia Farouk,n.farouk@cohort.edu,Academic Staff,Computer Science,Eng Bldg · Room B-225
Youssef Adel,y.adel@cohort.edu,Student,Information Systems,Student Cohort · Level 4`;

export function AdminDirectoryPage({ initialTab = 'users' } = {}) {
  const { lang, t, data, setData, showToast, logAudit, navigate, api } = useCohort();
  const [directoryStatus, setDirectoryStatus] = useState('loading');
  const [directoryError, setDirectoryError] = useState('');
  const [availableRoles, setAvailableRoles] = useState([]);
  const [faculties, setFaculties] = useState([]);
  const [academicCourses, setAcademicCourses] = useState([]);
  const [courseDepartmentId, setCourseDepartmentId] = useState('');
  const [courseFacultyId, setCourseFacultyId] = useState('');
  const [structureStatus, setStructureStatus] = useState('loading');
  const [structureError, setStructureError] = useState('');
  const [selectedRoleId, setSelectedRoleId] = useState('');
  const [roleActionError, setRoleActionError] = useState('');
  const [roleActionBusy, setRoleActionBusy] = useState(false);

  useEffect(() => {
    let active = true;
    api.adminDirectory().then((result) => {
      if (!active) return;
      setData((previous) => ({ ...previous, directoryUsers: result.users }));
      setDirectoryStatus('ready');
      setDirectoryError('');
    }).catch((error) => {
      if (!active) return;
      setDirectoryStatus('error');
      setDirectoryError(error?.message || 'Could not load the live account directory.');
    });
    return () => { active = false; };
  }, [api, setData]);
  useEffect(() => {
    let active = true;
    api.adminAcademicStructure().then((result) => {
      if (!active) return;
      setFaculties(result.faculties || []);
      setAcademicCourses(result.courses || []);
      setData((previous) => ({ ...previous, departments: result.departments || [] }));
      setStructureStatus('ready'); setStructureError('');
    }).catch((error) => {
      if (!active) return;
      setStructureStatus('error'); setStructureError(error?.message || 'Could not load the academic catalogue.');
    });
    return () => { active = false; };
  }, [api, setData]);
  useEffect(() => {
    let active = true;
    api.adminRoles().then((result) => { if (active) setAvailableRoles(result); })
      .catch((error) => { if (active) setRoleActionError(error?.message || 'Could not load assignable roles.'); });
    return () => { active = false; };
  }, [api]);

  const refreshDirectory = async () => {
    const result = await api.adminDirectory();
    setData((previous) => ({ ...previous, directoryUsers: result.users }));
  };
  const assignRole = async (userId) => {
    if (!selectedRoleId || roleActionBusy) return;
    setRoleActionBusy(true); setRoleActionError('');
    try {
      await api.assignAdminRole(userId, selectedRoleId);
      await refreshDirectory(); setSelectedRoleId('');
      showToast(t('Role assigned and recorded in the audit log.', 'Role assigned.'));
    } catch (error) { setRoleActionError(error?.message || 'Could not assign this role.'); }
    finally { setRoleActionBusy(false); }
  };
  const revokeRole = async (userId, assignmentId) => {
    if (roleActionBusy) return;
    setRoleActionBusy(true); setRoleActionError('');
    try {
      await api.revokeAdminRole(userId, assignmentId);
      await refreshDirectory();
      showToast(t('Role revoked and recorded in the audit log.', 'Role revoked.'));
    } catch (error) { setRoleActionError(error?.message || 'Could not revoke this role.'); }
    finally { setRoleActionBusy(false); }
  };

  const [activeTab, setActiveTab] = useState(initialTab);

  // Users & Roles state
  const [userQuery, setUserQuery] = useState('');
  const [roleFilter, setRoleFilter] = useState('All');
  const [lifecycleFilter, setLifecycleFilter] = useState('All');
  const [selectedUserIds, setSelectedUserIds] = useState([]);
  const [inspectedUserId, setInspectedUserId] = useState(null);
  const [addUserOpen, setAddUserOpen] = useState(false);
  const [csvImportOpen, setCsvImportOpen] = useState(false);
  const [csvRaw, setCsvRaw] = useState(SAMPLE_CSV);

  const [newUserName, setNewUserName] = useState('');
  const [newUserNameAr, setNewUserNameAr] = useState('');
  const [newUserEmail, setNewUserEmail] = useState('');
  const [newUserCategory, setNewUserCategory] = useState('Student');
  const [newUserDepartment, setNewUserDepartment] = useState('Computer Science');
  const [newUserRoom, setNewUserRoom] = useState('Student Cohort · Level 6');
  const [newUserLifecycle, setNewUserLifecycle] = useState('Active');
  const [userFormError, setUserFormError] = useState('');

  // Faculty and department editors
  const [facultyDrawerOpen, setFacultyDrawerOpen] = useState(false);
  const [editingFacultyId, setEditingFacultyId] = useState(null);
  const [facultyCode, setFacultyCode] = useState('');
  const [facultyName, setFacultyName] = useState('');
  const [facultyError, setFacultyError] = useState('');
  const [deptDrawerOpen, setDeptDrawerOpen] = useState(false);
  const [editingDeptId, setEditingDeptId] = useState(null);
  const [deptCode, setDeptCode] = useState('');
  const [deptName, setDeptName] = useState('');
  const [deptNameAr, setDeptNameAr] = useState('');
  const [deptFaculty, setDeptFaculty] = useState('Faculty of Computing & AI');
  const [deptHead, setDeptHead] = useState('');
  const [deptStatus, setDeptStatus] = useState('Active');

  // Course Catalog Drawer state
  const [courseDrawerOpen, setCourseDrawerOpen] = useState(false);
  const [editingCourseId, setEditingCourseId] = useState(null);
  const [courseCode, setCourseCode] = useState('');
  const [courseName, setCourseName] = useState('');
  const [courseNameAr, setCourseNameAr] = useState('');
  const [courseCredits, setCourseCredits] = useState(3);
  const [coursePrereq, setCoursePrereq] = useState('');
  const [courseTeacher, setCourseTeacher] = useState('Dr. Michael Tan');
  const [courseTa, setCourseTa] = useState('Eng. Kareem Adel');
  const [courseEnrolled, setCourseEnrolled] = useState(30);
  const [courseCapacity, setCourseCapacity] = useState(45);
  const [courseError, setCourseError] = useState('');

  const users = useMemo(() => directoryStatus === 'ready' ? data.directoryUsers || [] : [], [data.directoryUsers, directoryStatus]);
  const departments = useMemo(() => data.departments || [], [data.departments]);
  const courses = useMemo(() => data.courses || [], [data.courses]);

  const filteredUsers = useMemo(() => {
    const q = userQuery.trim().toLowerCase();
    return users.filter((u) => {
      if (roleFilter !== 'All' && u.category !== roleFilter) return false;
      if (lifecycleFilter !== 'All' && (u.lifecycle || 'Active') !== lifecycleFilter) return false;
      if (!q) return true;
      const hay = `${u.id} ${u.name} ${u.nameAr || ''} ${u.email || ''} ${u.department || ''} ${u.subRole || ''}`.toLowerCase();
      return hay.includes(q);
    });
  }, [lifecycleFilter, roleFilter, userQuery, users]);

  const inspectedUser = useMemo(
    () => users.find((u) => u.id === inspectedUserId) || null,
    [inspectedUserId, users]
  );

  const parsedCsvPreview = useMemo(() => {
    try {
      const rows = parseCSV(csvRaw);
      if (rows.length < 2) return { error: t('Provide header row and at least one record.', 'أدخل صف العناوين وسجلاً واحداً على الأقل.'), valid: [], skipped: 0 };
      const headers = rows[0].map((h) => h.trim().toLowerCase());
      const nameIdx = headers.indexOf('name');
      const emailIdx = headers.indexOf('email');
      const catIdx = headers.indexOf('category');
      const deptIdx = headers.indexOf('department');
      const roomIdx = headers.indexOf('room');
      if (nameIdx < 0 || emailIdx < 0) {
        return { error: t('CSV must include "name" and "email" columns.', 'يجب أن يتضمن ملف CSV عمودي name و email.'), valid: [], skipped: 0 };
      }
      const valid = [];
      let skipped = 0;
      rows.slice(1).forEach((cells, idx) => {
        const email = (cells[emailIdx] || '').trim();
        const name = (cells[nameIdx] || '').trim();
        if (!name || !email) {
          skipped++;
          return;
        }
        const err = validateRecord('users', { email }, null, { users: [...users, ...valid] });
        if (err) {
          skipped++;
          return;
        }
        const rawCat = (cells[catIdx] || 'Student').trim();
        const category = ['Student', 'Academic Staff', 'Administrator'].includes(rawCat)
          ? rawCat
          : 'Student';
        valid.push({
          id: `p-csv-${Date.now()}-${idx}`,
          name,
          nameAr: name,
          email,
          category,
          subRole: category === 'Administrator' ? 'University Administrator' : category === 'Academic Staff' ? 'Lecturer' : 'Undergraduate Student',
          subRoleAr: category === 'Administrator' ? 'إداري جامعي' : category === 'Academic Staff' ? 'محاضر' : 'طالب جامعي',
          department: (cells[deptIdx] || 'Computer Science').trim(),
          departmentAr: (cells[deptIdx] || 'علوم الحاسب').trim(),
          room: (cells[roomIdx] || 'Main Campus').trim(),
          buildingId: 'Engineering',
          status: 'Active',
          statusAr: 'نشط',
          lifecycle: 'Active',
          secondaryRole: '',
        });
      });
      return { error: '', valid, skipped };
    } catch (err) {
      return { error: err.message || 'Invalid CSV', valid: [], skipped: 0 };
    }
  }, [csvRaw, t, users]);

  const toggleSelectUser = (id) => {
    setSelectedUserIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
    );
  };

  const handleBulkLifecycle = async (nextLifecycle) => {
    if (!selectedUserIds.length) return;
    const status = ({ Active: 'active', Invited: 'invited', Suspended: 'suspended', Graduated: 'graduated', Archived: 'archived' })[nextLifecycle];
    if (!status) return;
    try {
      await api.updateAdminUserStatuses(selectedUserIds, status);
      await refreshDirectory();
      showToast(t(`Updated ${selectedUserIds.length} account(s) to ${nextLifecycle}.`, `تم تحديث ${selectedUserIds.length} حسابات إلى ${nextLifecycle}.`));
      setSelectedUserIds([]);
    } catch (error) {
      showToast(error?.message || t('Account lifecycle could not be updated.', 'تعذر تحديث حالة الحسابات.'));
    }
  };

  const handleCreateUser = (e) => {
    e.preventDefault();
    if (!newUserName.trim() || !newUserEmail.trim()) {
      setUserFormError(t('Name and email are required.', 'الاسم والبريد الإلكتروني مطلوبان.'));
      return;
    }
    const err = validateRecord('users', { email: newUserEmail.trim() }, null, { users });
    if (err) {
      setUserFormError(err);
      return;
    }
    const newEntry = {
      id: `p-${Date.now()}`,
      name: newUserName.trim(),
      nameAr: newUserNameAr.trim() || newUserName.trim(),
      email: newUserEmail.trim(),
      category: newUserCategory,
      subRole:
        newUserCategory === 'Administrator'
          ? 'Registrar Staff'
          : newUserCategory === 'Academic Staff'
            ? 'Faculty Member'
            : 'Undergraduate Student',
      subRoleAr:
        newUserCategory === 'Administrator'
          ? 'مسؤول إداري'
          : newUserCategory === 'Academic Staff'
            ? 'عضو هيئة تدريس'
            : 'طالب جامعي',
      department: newUserDepartment,
      departmentAr: newUserDepartment,
      room: newUserRoom.trim() || 'Main Campus',
      buildingId: newUserCategory === 'Administrator' ? 'Admin Bldg' : 'Engineering',
      status: 'Active',
      statusAr: 'نشط',
      lifecycle: newUserLifecycle,
      secondaryRole: '',
    };
    setData((prev) => ({
      ...prev,
      directoryUsers: [newEntry, ...(prev.directoryUsers || [])],
    }));
    logAudit('User Provisioned', `${newEntry.name} (${newEntry.category})`, newEntry.email);
    setAddUserOpen(false);
    setNewUserName('');
    setNewUserNameAr('');
    setNewUserEmail('');
    setUserFormError('');
    showToast(t(`Added ${newEntry.name} to directory.`, `تمت إضافة ${newEntry.name} إلى الدليل.`));
  };

  const handleCommitCsvImport = () => {
    if (parsedCsvPreview.error || !parsedCsvPreview.valid.length) return;
    setData((prev) => ({
      ...prev,
      directoryUsers: [...parsedCsvPreview.valid, ...(prev.directoryUsers || [])],
    }));
    logAudit(
      'CSV Directory Import',
      `${parsedCsvPreview.valid.length} accounts`,
      `Imported ${parsedCsvPreview.valid.length} valid accounts (${parsedCsvPreview.skipped} skipped).`
    );
    setCsvImportOpen(false);
    showToast(
      t(
        `Imported ${parsedCsvPreview.valid.length} user(s) from CSV.`,
        `تم استيراد ${parsedCsvPreview.valid.length} مستخدم من ملف CSV.`
      )
    );
  };

  const updateSingleUser = async (id, patch, auditAction) => {
    if (!Object.prototype.hasOwnProperty.call(patch, 'lifecycle')) return;
    const status = ({ Active: 'active', Invited: 'invited', Suspended: 'suspended', Graduated: 'graduated', Archived: 'archived' })[patch.lifecycle];
    if (!status) return;
    try {
      await api.updateAdminUserStatuses([id], status);
      await refreshDirectory();
      const target = users.find((u) => u.id === id);
      showToast(t(`Updated ${target?.name || 'account'} to ${patch.lifecycle}.`, `تم تحديث حالة الحساب إلى ${patch.lifecycle}.`));
    } catch (error) {
      showToast(error?.message || t('Account governance could not be updated.', 'تعذر تحديث حالة الحساب.'));
    }
  };

  const openFacultyEditor = (faculty = null) => {
    setFacultyError('');
    setEditingFacultyId(faculty?.id || null);
    setFacultyCode(faculty?.code || '');
    setFacultyName(faculty?.name || '');
    setFacultyDrawerOpen(true);
  };

  const handleSaveFaculty = async (e) => {
    e.preventDefault();
    if (!facultyCode.trim() || !facultyName.trim()) return;
    try {
      const input = { code: facultyCode.trim().toUpperCase(), name: facultyName.trim() };
      if (editingFacultyId) await api.updateAdminFaculty(editingFacultyId, input);
      else await api.createAdminFaculty(input);
      const refreshed = await api.adminAcademicStructure();
      setFaculties(refreshed.faculties || []);
      setAcademicCourses(refreshed.courses || []);
      setData((previous) => ({ ...previous, departments: refreshed.departments || [] }));
      logAudit(editingFacultyId ? 'Faculty Updated' : 'Faculty Created', input.code, input.name);
      setFacultyDrawerOpen(false);
      showToast(t(`Saved faculty ${input.code}.`, `تم حفظ الكلية ${input.code}.`));
    } catch (error) {
      setFacultyError(error?.message || t('Faculty could not be saved.', 'تعذر حفظ الكلية.'));
    }
  };

  const openDepartmentEditor = (dept = null) => {
    if (dept) {
      setEditingDeptId(dept.id);
      setDeptCode(dept.code);
      setDeptName(dept.name);
      setDeptNameAr(dept.nameAr || dept.name);
      setDeptFaculty(dept.facultyId || '');
      setDeptHead(dept.head);
      setDeptStatus(dept.status);
    } else {
      setEditingDeptId(null);
      setDeptCode('');
      setDeptName('');
      setDeptNameAr('');
      setDeptFaculty(faculties[0]?.id || '');
      setDeptHead('Dr. Leila Hassan');
      setDeptStatus('Active');
    }
    setDeptDrawerOpen(true);
  };

  const handleSaveDepartment = async (e) => {
    e.preventDefault();
    if (!deptCode.trim() || !deptName.trim() || !deptFaculty) return;
    try {
      const input = { code: deptCode.trim().toUpperCase(), name: deptName.trim(), facultyId: deptFaculty };
      if (editingDeptId) await api.updateAdminDepartment(editingDeptId, input);
      else await api.createAdminDepartment(input);
      const refreshed = await api.adminAcademicStructure();
      setFaculties(refreshed.faculties || []);
      setData((previous) => ({ ...previous, departments: refreshed.departments || [] }));
      logAudit(editingDeptId ? 'Department Updated' : 'Department Created', input.code, input.name);
      setDeptDrawerOpen(false);
      showToast(t(`Saved department ${input.code}.`, `تم حفظ بيانات قسم ${input.code}.`));
    } catch (error) {
      setStructureError(error?.message || t('Department could not be saved.', 'تعذر حفظ القسم.'));
    }
  };

  const openCourseEditor = (c = null) => {
    setCourseError('');
    if (c) {
      setEditingCourseId(c.id);
      setCourseCode(c.code);
      setCourseName(c.title);
      setCourseNameAr(c.title);
      setCourseCredits(c.creditHours || 3);
      setCourseDepartmentId(c.departmentId || '');
      setCourseFacultyId(c.facultyId || '');
    } else {
      setEditingCourseId(null);
      setCourseCode('');
      setCourseName('');
      setCourseNameAr('');
      setCourseCredits(3);
      setCourseDepartmentId(departments[0]?.id || '');
      setCourseFacultyId('');
    }
    setCourseDrawerOpen(true);
  };

  const handleSaveCourseLegacy = (e) => {
    e.preventDefault();
    const cleanCode = courseCode.trim().toUpperCase();
    if (!cleanCode || !courseName.trim()) {
      setCourseError(t('Course code and title are required.', 'رمز المقرر واسمه مطلوبان.'));
      return;
    }
    const err = validateRecord('offerings', {
      code: cleanCode,
      prerequisite: coursePrereq.trim().toUpperCase(),
      enrolled: Number(courseEnrolled),
      capacity: Number(courseCapacity),
    });
    if (err) {
      setCourseError(err);
      return;
    }
    const existing = courses.find((c) => c.id === editingCourseId);
    const nextCourse = {
      ...(existing || {}),
      id: cleanCode,
      name: courseName.trim(),
      nameAr: courseNameAr.trim() || courseName.trim(),
      teacher: courseTeacher.trim(),
      ta: courseTa.trim(),
      credits: Number(courseCredits) || 3,
      prerequisite: coursePrereq.trim().toUpperCase(),
      progress: existing?.progress ?? 0,
      grade: existing?.grade ?? 88,
      attendance: existing?.attendance ?? 95,
      section: existing?.section || 'Section A',
      enrolled: Number(courseEnrolled) || 0,
      capacity: Number(courseCapacity) || 45,
      accent: existing?.accent || '#FFF9E4',
      symbol: existing?.symbol || '◈',
      topic: existing?.topic || `${courseName.trim()} core syllabus & assessments`,
      topicAr: existing?.topicAr || courseNameAr.trim() || courseName.trim(),
    };

    setData((prev) => ({
      ...prev,
      courses: existing
        ? prev.courses.map((c) => (c.id === editingCourseId ? nextCourse : c))
        : [...prev.courses, nextCourse],
      customOfferings: existing
        ? prev.customOfferings
        : [
            ...(prev.customOfferings || []),
            {
              code: cleanCode,
              name: nextCourse.name,
              nameAr: nextCourse.nameAr,
              credits: nextCourse.credits,
              lecturer: nextCourse.teacher,
              prerequisite: nextCourse.prerequisite,
              lectures: [
                {
                  id: `${cleanCode}-L1`,
                  label: `Lecture 01 · Mon 15:30–17:00 · Hall 101`,
                  day: 'Mon',
                  start: '15:30',
                  end: '17:00',
                  room: 'Hall 101',
                },
              ],
              labs: [
                {
                  id: `${cleanCode}-LB1`,
                  label: `Lab A · Wed 15:00–16:30 · Lab C-102`,
                  day: 'Wed',
                  start: '15:00',
                  end: '16:30',
                  room: 'Lab C-102',
                },
              ],
              sections: [
                {
                  id: `${cleanCode}-S1`,
                  label: `Section 1 · Sun 15:30–16:30 · Room S-202`,
                  day: 'Sun',
                  start: '15:30',
                  end: '16:30',
                  room: 'Room S-202',
                },
              ],
            },
          ],
    }));

    logAudit(
      existing ? 'Course Cap/Spec Updated' : 'Course Offering Added',
      cleanCode,
      `${nextCourse.name} · Cap ${nextCourse.enrolled}/${nextCourse.capacity}`
    );
    setCourseDrawerOpen(false);
    showToast(t(`Saved course ${cleanCode}.`, `تم حفظ المقرر ${cleanCode}.`));
  };

  const handleSaveCourse = async (e) => {
    e.preventDefault();
    const cleanCode = courseCode.trim().toUpperCase();
    if (!cleanCode || !courseName.trim() || (Boolean(courseDepartmentId) === Boolean(courseFacultyId))) {
      setCourseError(t('Course code, title and exactly one academic owner are required.', 'رمز المقرر واسمه وتحديد جهة أكاديمية واحدة مطلوبة.'));
      return;
    }
    try {
      const input = { code: cleanCode, title: courseName.trim(), creditHours: Number(courseCredits), departmentId: courseDepartmentId || null, facultyId: courseFacultyId || null };
      if (editingCourseId) await api.updateAdminCourse(editingCourseId, input);
      else await api.createAdminCourse(input);
      const refreshed = await api.adminAcademicStructure();
      setFaculties(refreshed.faculties || []);
      setAcademicCourses(refreshed.courses || []);
      setData((previous) => ({ ...previous, departments: refreshed.departments || [] }));
      logAudit(editingCourseId ? 'Academic Course Updated' : 'Academic Course Created', cleanCode, input.title);
      setCourseDrawerOpen(false);
      showToast(t(`Saved course ${cleanCode}.`, `تم حفظ المقرر ${cleanCode}.`));
    } catch (error) {
      setCourseError(error?.message || t('Course could not be saved.', 'تعذر حفظ المقرر.'));
    }
  };

  return (
    <section className="page-enter space-y-6">
      <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
        <div>
          <p className="text-[11px] font-bold tracking-widest text-[#6E645D] uppercase">
            {t('USERS, FACULTIES & COURSE CATALOG', 'الدليل والأقسام وهيكل المقررات')}
          </p>
          <h1 className="mt-1 text-2xl font-bold tracking-tight text-[#302521] sm:text-3xl">
            {activeTab === 'courses' ? t('University Course Catalogue', 'University Course Catalogue') : t('Institutional Directory & Academic Structure', 'الدليل الجامعي والهيكل الأكاديمي')}
          </h1>
          <p className="mt-1 text-xs sm:text-sm text-[#6E645D]">
            {t(
              'Manage campus accounts, RBAC roles, bulk CSV imports, departments, and section seat capacities.',
              'إدارة الحسابات والأدوار واستيراد البيانات والأقسام العلمية وسعات الشعب الدراسية.'
            )}
          </p>
        </div>

        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() =>
              downloadSafeCsv(
                'cohort-directory-export.csv',
                ['ID', 'Name', 'Email', 'Role', 'Department', 'Lifecycle'],
                users.map((u) => [u.id, u.name, u.email, u.category, u.department, u.lifecycle || 'Active'])
              )
            }
            className="inline-flex min-h-[42px] items-center gap-1.5 rounded-xl border border-[#E8E3D9] bg-white px-3.5 py-2 text-xs font-bold text-[#302521] hover:border-[#B81104]"
          >
            <Download className="h-4 w-4 text-[#B81104]" aria-hidden="true" />
            <span>{t('Export CSV', 'تصدير CSV')}</span>
          </button>
          <button
            type="button"
            onClick={() => setCsvImportOpen(true)}
            disabled
            title={t('Bulk provisioning is not connected to an authorized identity invitation workflow yet.', 'لم يتم ربط إنشاء الحسابات الجماعي بتدفق دعوات الهوية المعتمد بعد.')}
            className="inline-flex min-h-[42px] items-center gap-1.5 rounded-xl border border-[#E9DBA9] bg-[#FFFACD] px-3.5 py-2 text-xs font-bold text-[#960D03] hover:bg-[#FFF2B5]"
          >
            <Upload className="h-4 w-4" aria-hidden="true" />
            <span>{t('CSV Import', 'استيراد CSV')}</span>
          </button>
          <button
            type="button"
            onClick={() => setAddUserOpen(true)}
            disabled
            title={t('Account provisioning requires the identity invitation service.', 'إنشاء الحساب يتطلب خدمة دعوات الهوية.')}
            className="inline-flex min-h-[42px] items-center gap-1.5 rounded-xl bg-[#B81104] px-4 py-2 text-xs font-bold text-[#FFFACD] hover:bg-[#940E03]"
          >
            <UserPlus className="h-4 w-4" aria-hidden="true" />
            <span>{t('+ Add User', '+ إضافة مستخدم')}</span>
          </button>
        </div>
      </div>

      <div className={`rounded-xl border px-4 py-3 text-xs ${directoryStatus === 'error' ? 'border-[#C93636]/40 bg-[#FFF1EF] text-[#9E1C0E]' : 'border-[#E8E3D9] bg-white text-[#6E645D]'}`} role="status">
        {directoryStatus === 'loading' ? t('Loading the live university account directory…', 'جارٍ تحميل دليل حسابات الجامعة المباشر…') : null}
        {directoryStatus === 'ready' ? t(`Live directory · ${users.length} accounts · tenant-scoped`, `الدليل المباشر · ${users.length} حساب · ضمن نطاق الجامعة`) : null}
        {directoryStatus === 'error' ? directoryError : null}
      </div>

      {/* Tabs */}
      <div
        role="tablist"
        aria-label={t('Directory sections', 'أقسام الدليل الجامعي')}
        className="flex flex-wrap gap-2 rounded-2xl border border-[#E8E3D9] bg-white p-2"
      >
        {[
          { id: 'users', label: t('Users & Roles', 'المستخدمون والأدوار'), count: users.length, Icon: Users },
          { id: 'departments', label: t('Faculties & Departments', 'الكليات والأقسام'), count: departments.length, Icon: Building2 },
          { id: 'courses', label: t('Courses & Sections', 'المقررات والشعب'), count: courses.length, Icon: BookOpen },
        ].map((tab) => {
          const Icon = tab.Icon;
          const active = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => setActiveTab(tab.id)}
              className={`inline-flex min-h-[42px] items-center gap-2 rounded-xl px-4 py-2 text-xs font-bold transition sm:text-sm ${
                active
                  ? 'bg-[#B81104] text-[#FFFACD]'
                  : 'text-[#6E645D] hover:bg-[#FFF9E4] hover:text-[#B81104]'
              }`}
            >
              <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>{tab.label}</span>
              <span
                className={`rounded-full px-2 py-0.5 text-[10px] font-extrabold tabular-nums ${
                  active ? 'bg-white/20 text-[#FFFACD]' : 'bg-[#FCFBF6] text-[#302521]'
                }`}
              >
                {tab.count}
              </span>
            </button>
          );
        })}
      </div>

      {/* TAB 1: USERS & ROLES */}
      {activeTab === 'users' ? (
        <div className="space-y-4">
          <div className="cohort-card p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="relative flex-1 min-w-[220px]">
                <Search
                  className="pointer-events-none absolute top-1/2 start-3 h-4 w-4 -translate-y-1/2 text-[#6E645D]"
                  aria-hidden="true"
                />
                <input
                  type="search"
                  value={userQuery}
                  onChange={(e) => setUserQuery(e.target.value)}
                  maxLength={100}
                  aria-label={t('Filter users by name, email or department', 'تصفية المستخدمين')}
                  placeholder={t('Search name, email, department, room...', 'ابحث بالاسم أو البريد أو القسم...')}
                  className="w-full min-h-[40px] rounded-xl border border-[#E8E3D9] bg-[#FCFBF6] ps-9 pe-3 text-xs text-[#302521]"
                />
              </div>

              <select
                value={lifecycleFilter}
                onChange={(e) => setLifecycleFilter(e.target.value)}
                aria-label={t('Filter by lifecycle state', 'تصفية حسب الحالة')}
                className="min-h-[40px] rounded-xl border border-[#E8E3D9] bg-[#FCFBF6] px-3 text-xs font-semibold text-[#302521]"
              >
                {LIFECYCLE_OPTIONS.map((lf) => (
                  <option key={lf} value={lf}>
                    {lf === 'All' ? t('All Lifecycles', 'كل الحالات') : lf}
                  </option>
                ))}
              </select>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap gap-1.5">
                {ROLE_FILTER_OPTIONS.map((rf) => (
                  <button
                    key={rf}
                    type="button"
                    aria-pressed={roleFilter === rf}
                    onClick={() => setRoleFilter(rf)}
                    className={`rounded-full border px-3 py-1 text-xs font-bold transition ${
                      roleFilter === rf
                        ? 'border-[#B81104] bg-[#FFFACD] text-[#B81104]'
                        : 'border-[#E8E3D9] bg-white text-[#6E645D] hover:text-[#302521]'
                    }`}
                  >
                    {rf === 'All' ? t('All Roles', 'كل الأدوار') : rf}
                  </button>
                ))}
              </div>

              {selectedUserIds.length > 0 ? (
                <div className="flex flex-wrap items-center gap-2 rounded-xl border border-[#E9DBA9] bg-[#FFFACD] px-3 py-1.5 text-xs">
                  <span className="font-extrabold text-[#960D03] tabular-nums">
                    {selectedUserIds.length} {t('selected', 'محدد')}
                  </span>
                  <button
                    type="button"
                    onClick={() => handleBulkLifecycle('Active')}
                    className="rounded-lg bg-[#16845B] px-2.5 py-1 text-[11px] font-bold text-white"
                  >
                    {t('Set Active', 'تفعيل')}
                  </button>
                  <button
                    type="button"
                    onClick={() => handleBulkLifecycle('Suspended')}
                    className="rounded-lg border border-[#E9DBA9] bg-white px-2.5 py-1 text-[11px] font-bold text-[#80540D]"
                  >
                    {t('Suspend', 'إيقاف')}
                  </button>
                  <button
                    type="button"
                    onClick={() => handleBulkLifecycle('Archived')}
                    className="rounded-lg border border-[#C93636]/40 bg-white px-2.5 py-1 text-[11px] font-bold text-[#C93636]"
                  >
                    {t('Archive', 'أرشفة')}
                  </button>
                </div>
              ) : null}
            </div>
          </div>

          <div className="cohort-card overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-start text-xs sm:text-sm">
                <thead>
                  <tr className="h-[44px] border-b border-[#E8E3D9] bg-[#FCFBF6] text-[11px] font-bold text-[#6E645D]">
                    <th className="w-10 px-3 text-center">
                      <span className="sr-only">{t('Select', 'تحديد')}</span>
                    </th>
                    <th className="px-3.5 text-start">{t('Name & Email', 'الاسم والبريد')}</th>
                    <th className="px-3 text-start">{t('Role & Scope', 'الدور والصلاحية')}</th>
                    <th className="px-3 text-start">{t('Department', 'القسم')}</th>
                    <th className="px-3 text-start">{t('Lifecycle', 'الحالة')}</th>
                    <th className="px-3.5 text-end">{t('Actions', 'إجراءات')}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E8E3D9]">
                  {filteredUsers.map((u) => (
                    <tr key={u.id} className="h-[52px] hover:bg-[#FCFBF6]">
                      <td className="px-3 text-center">
                        <input
                          type="checkbox"
                          checked={selectedUserIds.includes(u.id)}
                          onChange={() => toggleSelectUser(u.id)}
                          aria-label={t(`Select ${u.name}`, `تحديد ${u.name}`)}
                          className="h-4 w-4 accent-[#B81104]"
                        />
                      </td>
                      <td className="px-3.5 py-2.5">
                        <div className="font-bold text-[#302521]">
                          {lang === 'ar' ? u.nameAr || u.name : u.name}
                        </div>
                        <div className="text-[11px] text-[#6E645D]">{u.email}</div>
                      </td>
                      <td className="px-3 py-2.5">
                        <span className="font-semibold text-[#302521]">{u.category}</span>
                        {u.secondaryRole ? (
                          <span className="ms-1.5 rounded bg-[#FFFACD] px-1.5 py-0.5 text-[10px] font-bold text-[#960D03]">
                            {u.secondaryRole}
                          </span>
                        ) : null}
                      </td>
                      <td className="px-3 py-2.5 text-xs text-[#6E645D]">
                        {lang === 'ar' ? u.departmentAr || u.department : u.department}
                      </td>
                      <td className="px-3 py-2.5">
                        <StatusBadge status={u.lifecycle || 'Active'} />
                      </td>
                      <td className="px-3.5 py-2.5 text-end">
                        <button
                          type="button"
                          onClick={() => setInspectedUserId(u.id)}
                          className="min-h-[34px] rounded-lg border border-[#E8E3D9] bg-white px-3 py-1 text-xs font-bold text-[#B81104] hover:border-[#B81104]"
                        >
                          {t('Inspect', 'فحص')}
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      ) : null}

      {/* TAB 2: FACULTIES & DEPARTMENTS */}
      {activeTab === 'departments' ? (
        <div className="space-y-4">
          {structureStatus === 'loading' && <p className="text-xs text-[#6E645D]">{t('Loading university academic structure…', 'جارٍ تحميل الهيكل الأكاديمي للجامعة…')}</p>}
          {structureError && <p role="alert" className="rounded-xl bg-red-50 px-4 py-3 text-xs text-red-700">{structureError}</p>}
          {structureStatus === 'ready' && faculties.length === 0 && <p className="rounded-xl bg-[#FFFACD] px-4 py-3 text-xs text-[#6E645D]">{t('No faculties are configured yet. Create a faculty before adding departments.', 'لا توجد كليات مهيأة بعد. أنشئ كلية قبل إضافة الأقسام.')}</p>}
          <div className="flex flex-wrap justify-end gap-2">
            <button type="button" onClick={() => openFacultyEditor(null)} className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border border-[#E8E3D9] bg-white px-4 py-2 text-xs font-bold text-[#B81104]">
              <Plus className="h-4 w-4" aria-hidden="true" />{t('Add Faculty', 'إضافة كلية')}
            </button>
            <button
              type="button"
              onClick={() => openDepartmentEditor(null)}
              className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl bg-[#B81104] px-4 py-2 text-xs font-bold text-[#FFFACD] hover:bg-[#940E03]"
            >
              <Plus className="h-4 w-4" aria-hidden="true" />
              <span>{t('Add Department', 'إضافة قسم علمي')}</span>
            </button>
          </div>
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">
            {faculties.map((faculty) => <div key={faculty.id} className="cohort-card flex items-center justify-between gap-2 rounded-xl p-3"><div><p className="text-xs font-extrabold text-[#302521]">{faculty.code}</p><p className="text-xs text-[#6E645D]">{faculty.name}</p></div><button type="button" onClick={() => openFacultyEditor(faculty)} className="rounded-lg border border-[#E8E3D9] bg-white px-2.5 py-1 text-xs font-bold text-[#B81104]">{t('Edit', 'تعديل')}</button></div>)}
          </div>
          <div className="cohort-card overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-start text-xs sm:text-sm">
                <thead>
                  <tr className="h-[44px] border-b border-[#E8E3D9] bg-[#FCFBF6] text-[11px] font-bold text-[#6E645D]">
                    <th className="px-4 text-start">{t('Department', 'القسم')}</th>
                    <th className="px-3 text-start">{t('Faculty', 'الكلية')}</th>
                    <th className="px-3 text-end">{t('Courses / Students', 'المقررات / الطلاب')}</th>
                    <th className="px-3 text-start">{t('Status', 'الحالة')}</th>
                    <th className="px-4 text-end">{t('Manage', 'إدارة')}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E8E3D9]">
                  {departments.map((d) => (
                    <tr key={d.id} className="h-[52px] hover:bg-[#FCFBF6]">
                      <td className="px-4 py-2.5 font-bold text-[#302521]">
                        {d.code} · {lang === 'ar' ? d.nameAr || d.name : d.name}
                      </td>
                      <td className="px-3 py-2.5 text-xs text-[#6E645D]">
                        {lang === 'ar' ? d.facultyAr || d.faculty : d.faculty}
                      </td>
                      <td className="px-3 py-2.5 text-end text-xs tabular-nums text-[#302521]">
                        {d.activeCourses} · {d.studentCount}
                      </td>
                      <td className="px-3 py-2.5">
                        <StatusBadge status={d.status} />
                      </td>
                      <td className="px-4 py-2.5 text-end">
                        <button
                          type="button"
                          onClick={() => openDepartmentEditor(d)}
                          className="rounded-lg border border-[#E8E3D9] bg-white px-3 py-1 text-xs font-bold text-[#B81104] hover:border-[#B81104]"
                        >
                          {t('Edit', 'تعديل')}
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      ) : null}

      {/* TAB 3: COURSES & SECTIONS */}
      {activeTab === 'courses' ? (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-xs text-[#6E645D]">
              {t(
                'Course catalogue records are stored in the university database and scoped to the owning department or faculty.',
                'تُحفظ بيانات المقررات في قاعدة الجامعة وترتبط بالقسم أو الكلية المالكة.'
              )}
            </p>
            <button
              type="button"
              onClick={() => openCourseEditor(null)}
              className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl bg-[#B81104] px-4 py-2 text-xs font-bold text-[#FFFACD] hover:bg-[#940E03]"
            >
              <Plus className="h-4 w-4" aria-hidden="true" />
              <span>{t('Add Academic Course', 'إضافة مقرر أكاديمي')}</span>
            </button>
          </div>
          <div className="cohort-card overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-start text-xs sm:text-sm">
                <thead>
                  <tr className="h-[44px] border-b border-[#E8E3D9] bg-[#FCFBF6] text-[11px] font-bold text-[#6E645D]">
                    <th className="px-4 text-start">{t('Course', 'المقرر')}</th>
                    <th className="px-3 text-start">{t('Academic Owner', 'الجهة الأكاديمية')}</th>
                    <th className="px-3 text-center">{t('Credits', 'الساعات')}</th>
                    <th className="px-3 text-start">{t('Level', 'المستوى')}</th>
                    <th className="px-3 text-end">{t('Status', 'الحالة')}</th>
                    <th className="px-4 text-end">{t('Actions', 'إجراءات')}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E8E3D9]">
                  {academicCourses.map((c) => (
                    <tr key={c.id} className="h-[52px] hover:bg-[#FCFBF6]">
                      <td className="px-4 py-2.5 font-bold text-[#302521]">{c.code} · {c.title}</td>
                      <td className="px-3 py-2.5 text-xs text-[#6E645D]">{c.owner}</td>
                      <td className="px-3 py-2.5 text-center tabular-nums font-semibold">{c.creditHours}</td>
                      <td className="px-3 py-2.5 text-xs font-semibold text-[#960D03]">{c.level ? t('Level', 'المستوى') + ' ' + c.level : t('Not set', 'غير محدد')}</td>
                      <td className="px-3 py-2.5 text-end text-xs font-bold text-[#302521]">{c.active ? t('Active', 'نشط') : t('Inactive', 'غير نشط')}</td>
                      <td className="px-4 py-2.5 text-end">
                        <button type="button" onClick={() => openCourseEditor(c)} className="rounded-lg border border-[#E8E3D9] bg-white px-2.5 py-1 text-xs font-bold text-[#B81104] hover:border-[#B81104]">{t('Edit course', 'تعديل المقرر')}</button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      ) : null}

      {/* SLIDE-OVER 1: INSPECT USER */}
      <AdminSlideOver
        open={Boolean(inspectedUser)}
        onClose={() => setInspectedUserId(null)}
        title={inspectedUser ? (lang === 'ar' ? inspectedUser.nameAr || inspectedUser.name : inspectedUser.name) : ''}
        subtitle={inspectedUser ? `${inspectedUser.id} · ${inspectedUser.email}` : ''}
        badgeStatus={inspectedUser?.lifecycle || 'Active'}
      >
        {inspectedUser ? (
          <div className="space-y-4">
            <div className="cohort-card p-4 space-y-3">
              <h3 className="text-xs font-extrabold uppercase tracking-wider text-[#6E645D]">
                {t('Role & Secondary Responsibility', 'الدور والصلاحيات')}
              </h3>
              <div className="space-y-3">
                <p className="text-xs text-[#6E645D]">{t('Account category', 'Account category')}: <strong>{inspectedUser.category}</strong></p>
                <div className="flex flex-wrap gap-2">
                  {(inspectedUser.roleAssignments || []).map((assignment) => (
                    <span key={assignment.assignmentId} className="inline-flex items-center gap-2 rounded-full border border-[#E8E3D9] bg-white px-3 py-1 text-xs font-semibold">
                      {assignment.key}
                      <button type="button" disabled={roleActionBusy} onClick={() => revokeRole(inspectedUser.id, assignment.assignmentId)} className="font-bold text-[#B81104] disabled:opacity-40" aria-label={t('Revoke role', 'Revoke role')}>×</button>
                    </span>
                  ))}
                  {!(inspectedUser.roleAssignments || []).length ? <span className="text-xs text-[#8A8178]">{t('No active university roles.', 'No active university roles.')}</span> : null}
                </div>
                <div className="flex flex-col gap-2 sm:flex-row">
                  <select value={selectedRoleId} onChange={(e) => setSelectedRoleId(e.target.value)} className="min-h-[40px] flex-1 rounded-xl border border-[#E8E3D9] bg-white px-3 text-xs font-bold">
                    <option value="">{t('Select a role to assign', 'Select a role to assign')}</option>
                    {availableRoles.filter((role) => !(inspectedUser.roleAssignments || []).some((item) => item.roleId === role.id)).map((role) => <option key={role.id} value={role.id}>{role.name} ({role.key})</option>)}
                  </select>
                  <button type="button" disabled={!selectedRoleId || roleActionBusy} onClick={() => assignRole(inspectedUser.id)} className="min-h-[40px] rounded-xl bg-[#B81104] px-4 text-xs font-bold text-white disabled:opacity-40">{roleActionBusy ? t('Saving…', 'جارٍ الحفظ…') : t('Assign role', 'Assign role')}</button>
                </div>
                {roleActionError ? <p role="alert" className="text-xs font-semibold text-[#9E1C0E]">{roleActionError}</p> : null}
              </div>
            </div>

            <div className="cohort-card p-4 space-y-3">
              <h3 className="text-xs font-extrabold uppercase tracking-wider text-[#6E645D]">
                {t('Account Lifecycle State', 'حالة الحساب في النظام')}
              </h3>
              <div className="flex flex-wrap gap-2">
                {['Active', 'Invited', 'Suspended', 'Graduated', 'Archived'].map((state) => (
                  <button
                    key={state}
                    type="button"
                    onClick={() =>
                      updateSingleUser(inspectedUser.id, { lifecycle: state }, 'Lifecycle Transition')
                    }
                    className={`min-h-[38px] rounded-xl border px-3 py-1.5 text-xs font-bold transition ${
                      (inspectedUser.lifecycle || 'Active') === state
                        ? 'border-[#B81104] bg-[#B81104] text-[#FFFACD]'
                        : 'border-[#E8E3D9] bg-white text-[#302521] hover:border-[#B81104]'
                    }`}
                  >
                    {state}
                  </button>
                ))}
              </div>
            </div>
          </div>
        ) : null}
      </AdminSlideOver>

      {/* SLIDE-OVER 2: ADD USER */}
      <AdminSlideOver
        open={addUserOpen}
        onClose={() => setAddUserOpen(false)}
        title={t('Provision New Campus Account', 'إضافة حساب جامعي جديد')}
        subtitle={t('Validates against duplicate emails in directory.', 'يتم التحقق تلقائياً من عدم تكرار البريد الإلكتروني.')}
      >
        <form onSubmit={handleCreateUser} className="space-y-4">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label htmlFor="add-u-name" className="block text-xs font-bold text-[#6E645D] mb-1">
                {t('Full Name (EN)', 'الاسم الكامل (إنجليزي)')}
              </label>
              <input
                id="add-u-name"
                type="text"
                value={newUserName}
                onChange={(e) => setNewUserName(e.target.value)}
                className="w-full min-h-[40px] rounded-xl border border-[#E8E3D9] bg-white px-3 text-xs"
              />
            </div>
            <div>
              <label htmlFor="add-u-name-ar" className="block text-xs font-bold text-[#6E645D] mb-1">
                {t('Full Name (AR)', 'الاسم الكامل (عربي)')}
              </label>
              <input
                id="add-u-name-ar"
                type="text"
                value={newUserNameAr}
                onChange={(e) => setNewUserNameAr(e.target.value)}
                className="w-full min-h-[40px] rounded-xl border border-[#E8E3D9] bg-white px-3 text-xs"
              />
            </div>
          </div>
          <div>
            <label htmlFor="add-u-email" className="block text-xs font-bold text-[#6E645D] mb-1">
              {t('University Email', 'البريد الجامعي')}
            </label>
            <input
              id="add-u-email"
              type="email"
              value={newUserEmail}
              onChange={(e) => setNewUserEmail(e.target.value)}
              className="w-full min-h-[40px] rounded-xl border border-[#E8E3D9] bg-white px-3 text-xs"
            />
          </div>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <div>
              <label htmlFor="add-u-role" className="block text-xs font-bold text-[#6E645D] mb-1">
                {t('Role', 'الدور')}
              </label>
              <select
                id="add-u-role"
                value={newUserCategory}
                onChange={(e) => setNewUserCategory(e.target.value)}
                className="w-full min-h-[40px] rounded-xl border border-[#E8E3D9] bg-white px-2.5 text-xs font-bold"
              >
                <option value="Student">Student</option>
                <option value="Academic Staff">Academic Staff</option>
                <option value="Administrator">Administrator</option>
              </select>
            </div>
            <div>
              <label htmlFor="add-u-dept" className="block text-xs font-bold text-[#6E645D] mb-1">
                {t('Department', 'القسم')}
              </label>
              <input
                id="add-u-dept"
                type="text"
                value={newUserDepartment}
                onChange={(e) => setNewUserDepartment(e.target.value)}
                className="w-full min-h-[40px] rounded-xl border border-[#E8E3D9] bg-white px-3 text-xs"
              />
            </div>
            <div>
              <label htmlFor="add-u-life" className="block text-xs font-bold text-[#6E645D] mb-1">
                {t('Lifecycle', 'الحالة')}
              </label>
              <select
                id="add-u-life"
                value={newUserLifecycle}
                onChange={(e) => setNewUserLifecycle(e.target.value)}
                className="w-full min-h-[40px] rounded-xl border border-[#E8E3D9] bg-white px-2.5 text-xs font-bold"
              >
                <option value="Active">Active</option>
                <option value="Admitted">Admitted</option>
              </select>
            </div>
          </div>
          {userFormError ? (
            <p role="alert" className="rounded-xl bg-[#FFE9E5] px-3 py-2 text-xs font-semibold text-[#9E1C0E]">
              {userFormError}
            </p>
          ) : null}
          <button
            type="submit"
            className="w-full min-h-[44px] rounded-xl bg-[#B81104] px-4 py-2 text-xs font-bold text-[#FFFACD] hover:bg-[#940E03]"
          >
            {t('Validate & Add User', 'حفظ وإضافة المستخدم')}
          </button>
        </form>
      </AdminSlideOver>

      {/* SLIDE-OVER 3: BULK CSV IMPORT */}
      <AdminSlideOver
        open={csvImportOpen}
        onClose={() => setCsvImportOpen(false)}
        title={t('Bulk CSV User Import', 'استيراد المستخدمين عبر CSV')}
        subtitle={t('Uses Cohort RFC-4180 CSV parser & duplicate-email check.', 'يستخدم محلل CSV للتحقق من عدم التكرار قبل الحفظ.')}
      >
        <div className="space-y-4">
          <textarea
            rows={6}
            value={csvRaw}
            onChange={(e) => setCsvRaw(e.target.value)}
            aria-label={t('CSV content', 'محتوى CSV')}
            className="w-full rounded-xl border border-[#E8E3D9] bg-white p-3 font-mono text-xs text-[#302521]"
          />
          {parsedCsvPreview.error ? (
            <p className="rounded-xl bg-[#FFE9E5] p-3 text-xs font-semibold text-[#9E1C0E]">
              {parsedCsvPreview.error}
            </p>
          ) : (
            <div className="rounded-xl border border-[#E9DBA9] bg-[#FFFACD]/60 p-3 text-xs text-[#302521]">
              <p className="font-bold">
                <CheckCircle2 className="inline h-4 w-4 text-[#16845B] me-1" aria-hidden="true" />
                {t(
                  `Ready to import ${parsedCsvPreview.valid.length} account(s) (${parsedCsvPreview.skipped} duplicate/empty skipped).`,
                  `جاهز لاستيراد ${parsedCsvPreview.valid.length} حساب (تم تخطي ${parsedCsvPreview.skipped} مكرر/فارغ).`
                )}
              </p>
            </div>
          )}
          <button
            type="button"
            disabled={Boolean(parsedCsvPreview.error) || !parsedCsvPreview.valid.length}
            onClick={handleCommitCsvImport}
            className="w-full min-h-[44px] rounded-xl bg-[#B81104] px-4 py-2 text-xs font-bold text-[#FFFACD] hover:bg-[#940E03] disabled:opacity-40"
          >
            {t('Import Valid Accounts', 'استيراد الحسابات الصالحة')}
          </button>
        </div>
      </AdminSlideOver>

      {/* FACULTY EDITOR */}
      <AdminSlideOver open={facultyDrawerOpen} onClose={() => setFacultyDrawerOpen(false)} title={editingFacultyId ? t('Edit Faculty', 'تعديل الكلية') : t('Add Faculty', 'إضافة كلية')}>
        <form onSubmit={handleSaveFaculty} className="space-y-3">
          <input type="text" value={facultyCode} onChange={(e) => setFacultyCode(e.target.value)} required maxLength={20} placeholder={t('Faculty code', 'رمز الكلية')} className="w-full min-h-[40px] rounded-xl border border-[#E8E3D9] bg-white px-3 text-xs" />
          <input type="text" value={facultyName} onChange={(e) => setFacultyName(e.target.value)} required maxLength={120} placeholder={t('Faculty name', 'اسم الكلية')} className="w-full min-h-[40px] rounded-xl border border-[#E8E3D9] bg-white px-3 text-xs" />
          {facultyError && <p role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-xs text-red-700">{facultyError}</p>}
          <button type="submit" className="w-full min-h-[44px] rounded-xl bg-[#B81104] px-4 py-2 text-xs font-bold text-[#FFFACD]">{t('Save Faculty', 'حفظ الكلية')}</button>
        </form>
      </AdminSlideOver>

      {/* SLIDE-OVER 4: DEPARTMENT EDITOR */}
      <AdminSlideOver
        open={deptDrawerOpen}
        onClose={() => setDeptDrawerOpen(false)}
        title={editingDeptId ? t('Edit Department', 'تعديل القسم العلمي') : t('Add Department', 'إضافة قسم علمي')}
      >
        <form onSubmit={handleSaveDepartment} className="space-y-3">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <input
              type="text"
              value={deptCode}
              onChange={(e) => setDeptCode(e.target.value)}
              placeholder={t('Code (e.g. CS)', 'الرمز')}
              className="min-h-[40px] rounded-xl border border-[#E8E3D9] bg-white px-3 text-xs"
            />
            <select
              value={deptFaculty}
              onChange={(e) => setDeptFaculty(e.target.value)}
              required
              className="min-h-[40px] rounded-xl border border-[#E8E3D9] bg-white px-3 text-xs"
            >
              <option value="">{t('Select faculty', 'اختر الكلية')}</option>
              {faculties.map((faculty) => <option key={faculty.id} value={faculty.id}>{faculty.code} · {faculty.name}</option>)}
            </select>
          </div>
          <input
            type="text"
            value={deptName}
            onChange={(e) => setDeptName(e.target.value)}
            placeholder={t('Department Name (EN)', 'اسم القسم (إنجليزي)')}
            className="w-full min-h-[40px] rounded-xl border border-[#E8E3D9] bg-white px-3 text-xs"
          />
          <input
            type="text"
            value={deptNameAr}
            onChange={(e) => setDeptNameAr(e.target.value)}
            placeholder={t('Department Name (AR)', 'اسم القسم (عربي)')}
            className="w-full min-h-[40px] rounded-xl border border-[#E8E3D9] bg-white px-3 text-xs"
          />
          {structureError && <p role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-xs text-red-700">{structureError}</p>}
          <button
            type="submit"
            className="w-full min-h-[44px] rounded-xl bg-[#B81104] px-4 py-2 text-xs font-bold text-[#FFFACD]"
          >
            {t('Save Department', 'حفظ القسم')}
          </button>
        </form>
      </AdminSlideOver>

      {/* SLIDE-OVER 5: COURSE OFFERING & CAPACITY EDITOR */}
      <AdminSlideOver
        open={courseDrawerOpen}
        onClose={() => setCourseDrawerOpen(false)}
        title={editingCourseId ? t(`Edit ${courseCode}`, `تعديل ${courseCode}`) : t('Add Academic Course', 'إضافة مقرر أكاديمي')}
        subtitle={t('Create or update a persistent course catalogue record.', 'إنشاء أو تحديث سجل مقرر أكاديمي دائم.')}
      >
        <form onSubmit={handleSaveCourse} className="space-y-3">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <input
              type="text"
              value={courseCode}
              disabled={Boolean(editingCourseId)}
              onChange={(e) => setCourseCode(e.target.value)}
              placeholder={t('Course Code (e.g. CS410)', 'رمز المقرر')}
              className="min-h-[40px] rounded-xl border border-[#E8E3D9] bg-white px-3 text-xs disabled:bg-[#F3EFE6]"
            />
            <input
              type="number"
              min={1}
              max={6}
              value={courseCredits}
              onChange={(e) => setCourseCredits(e.target.value)}
              placeholder={t('Credits', 'الساعات')}
              className="min-h-[40px] rounded-xl border border-[#E8E3D9] bg-white px-3 text-xs tabular-nums"
            />
          </div>
          <input
            type="text"
            value={courseName}
            onChange={(e) => setCourseName(e.target.value)}
            placeholder={t('Course Name (EN)', 'اسم المقرر (إنجليزي)')}
            className="w-full min-h-[40px] rounded-xl border border-[#E8E3D9] bg-white px-3 text-xs"
          />
          <select value={courseDepartmentId} onChange={(e) => { setCourseDepartmentId(e.target.value); if (e.target.value) setCourseFacultyId(''); }} required className="w-full min-h-[40px] rounded-xl border border-[#E8E3D9] bg-white px-3 text-xs">
            <option value="">{t('Select owning department', 'اختر القسم الأكاديمي')}</option>
            {departments.map((department) => <option key={department.id} value={department.id}>{department.code} · {department.name}</option>)}
          </select>
          <select value={courseFacultyId} onChange={(e) => { setCourseFacultyId(e.target.value); if (e.target.value) setCourseDepartmentId(''); }} className="w-full min-h-[40px] rounded-xl border border-[#E8E3D9] bg-white px-3 text-xs">
            <option value="">{t('Or select a faculty owner', 'أو اختر كلية مالكة')}</option>
            {faculties.map((faculty) => <option key={faculty.id} value={faculty.id}>{faculty.code} · {faculty.name}</option>)}
          </select>


          {courseError ? (
            <p role="alert" className="rounded-xl bg-[#FFE9E5] px-3 py-2 text-xs font-semibold text-[#9E1C0E]">
              {courseError}
            </p>
          ) : null}
          <button
            type="submit"
            className="w-full min-h-[44px] rounded-xl bg-[#B81104] px-4 py-2 text-xs font-bold text-[#FFFACD]"
          >
            {t('Validate & Save Course', 'حفظ بيانات المقرر')}
          </button>
        </form>
      </AdminSlideOver>
    </section>
  );
}
