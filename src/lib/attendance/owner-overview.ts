import { createClient } from '@/lib/supabase/server';

export type StudentDayAttendanceStatus =
  | 'present'
  | 'absent'
  | 'late'
  | 'leave'
  | 'excused'
  | 'unmarked';

export interface OwnerAttendanceStudentRow {
  studentId: string;
  name: string;
  className: string;
  status: StudentDayAttendanceStatus;
  note: string | null;
}

export interface OwnerAttendanceBatchSummary {
  batchId: string;
  name: string;
  className: string;
  subject: string | null;
  teacherName: string | null;
  marked: boolean;
  totalStudents: number;
  presentCount: number;
  absentCount: number;
  lateCount: number;
  leaveCount: number;
  students: OwnerAttendanceStudentRow[];
}

export interface OwnerAttendanceOverview {
  date: string;
  todayDate: string;
  totalBatches: number;
  markedBatches: number;
  totalPresent: number;
  totalAbsent: number;
  totalLate: number;
  totalLeave: number;
  overallAttendancePct: number | null;
  batches: OwnerAttendanceBatchSummary[];
}

export function getTodayKarachiDate(): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Karachi',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date());
}

export function normalizeAttendanceDate(dateStr?: string | null): string {
  if (dateStr && /^\d{4}-\d{2}-\d{2}$/.test(dateStr)) {
    return dateStr;
  }
  return getTodayKarachiDate();
}

export async function getOwnerAttendanceOverview(
  academyId: string,
  dateStr?: string | null
): Promise<OwnerAttendanceOverview> {
  const todayDate = getTodayKarachiDate();
  const date = normalizeAttendanceDate(dateStr);
  const supabase = createClient();

  const { data: rawBatches } = await supabase
    .from('batches')
    .select('id, name, class_name, subject, teacher_name')
    .eq('academy_id', academyId)
    .eq('status', 'active')
    .order('class_name', { ascending: true })
    .order('name', { ascending: true });

  const batches = rawBatches || [];
  if (batches.length === 0) {
    return {
      date,
      todayDate,
      totalBatches: 0,
      markedBatches: 0,
      totalPresent: 0,
      totalAbsent: 0,
      totalLate: 0,
      totalLeave: 0,
      overallAttendancePct: null,
      batches: [],
    };
  }

  const batchIds = batches.map((b) => b.id);

  const [{ data: rawEnrollments }, { data: rawAttendance }] = await Promise.all([
    supabase
      .from('batch_students')
      .select(`
        batch_id,
        student_id,
        students (
          id,
          name,
          class_name,
          status
        )
      `)
      .in('batch_id', batchIds)
      .is('left_at', null),
    supabase
      .from('attendance')
      .select('batch_id, student_id, status, correction_reason')
      .in('batch_id', batchIds)
      .eq('attendance_date', date),
  ]);

  // If historical attendance exists for students no longer in batch_students, resolve their names cleanly
  const enrolledStudentIds = new Set(
    (rawEnrollments || []).map((row: any) => row.student_id as string)
  );
  const missingStudentIds = Array.from(
    new Set(
      (rawAttendance || [])
        .map((row: any) => row.student_id as string)
        .filter((id) => !enrolledStudentIds.has(id))
    )
  );

  const extraStudentsMap = new Map<string, { id: string; name: string; class_name: string }>();
  if (missingStudentIds.length > 0) {
    const { data: extraStudents } = await supabase
      .from('students')
      .select('id, name, class_name')
      .in('id', missingStudentIds);

    for (const s of extraStudents || []) {
      extraStudentsMap.set(s.id, s);
    }
  }

  const attendanceByBatch = new Map<
    string,
    Map<string, { status: StudentDayAttendanceStatus; note: string | null }>
  >();

  for (const row of rawAttendance || []) {
    let batchAtt = attendanceByBatch.get(row.batch_id);
    if (!batchAtt) {
      batchAtt = new Map();
      attendanceByBatch.set(row.batch_id, batchAtt);
    }
    const rawStatus = row.status as StudentDayAttendanceStatus;
    batchAtt.set(row.student_id, {
      status: rawStatus || 'unmarked',
      note: row.correction_reason || null,
    });
  }

  const rosterByBatch = new Map<
    string,
    Array<{ studentId: string; name: string; className: string }>
  >();

  for (const row of rawEnrollments || []) {
    const student = Array.isArray((row as any).students)
      ? (row as any).students[0]
      : (row as any).students;
    if (!student || student.status !== 'active') continue;

    let list = rosterByBatch.get(row.batch_id);
    if (!list) {
      list = [];
      rosterByBatch.set(row.batch_id, list);
    }
    if (!list.some((item) => item.studentId === student.id)) {
      list.push({
        studentId: student.id,
        name: student.name,
        className: student.class_name,
      });
    }
  }

  let totalPresent = 0;
  let totalAbsent = 0;
  let totalLate = 0;
  let totalLeave = 0;
  let totalMarkedRows = 0;

  const batchSummaries: OwnerAttendanceBatchSummary[] = batches.map((batch) => {
    const batchAttMap = attendanceByBatch.get(batch.id) || new Map();
    const roster = [...(rosterByBatch.get(batch.id) || [])];

    // Add any marked student from that date who has since left/archived
    for (const [studentId] of Array.from(batchAttMap.entries())) {
      if (!roster.some((item) => item.studentId === studentId)) {
        const extra = extraStudentsMap.get(studentId);
        if (extra) {
          roster.push({
            studentId: extra.id,
            name: extra.name,
            className: extra.class_name,
          });
        }
      }
    }

    roster.sort((a, b) => a.name.localeCompare(b.name));

    let presentCount = 0;
    let absentCount = 0;
    let lateCount = 0;
    let leaveCount = 0;

    for (const entry of Array.from(batchAttMap.values())) {
      if (entry.status === 'present') presentCount++;
      else if (entry.status === 'absent') absentCount++;
      else if (entry.status === 'late') lateCount++;
      else if (entry.status === 'leave' || entry.status === 'excused') leaveCount++;
    }

    const marked = batchAttMap.size > 0;
    totalPresent += presentCount;
    totalAbsent += absentCount;
    totalLate += lateCount;
    totalLeave += leaveCount;
    totalMarkedRows += batchAttMap.size;

    const students: OwnerAttendanceStudentRow[] = roster.map((student) => {
      const att = batchAttMap.get(student.studentId);
      return {
        studentId: student.studentId,
        name: student.name,
        className: student.className,
        status: att ? att.status : 'unmarked',
        note: att?.note || null,
      };
    });

    return {
      batchId: batch.id,
      name: batch.name,
      className: batch.class_name,
      subject: batch.subject || null,
      teacherName: batch.teacher_name || null,
      marked,
      totalStudents: students.length,
      presentCount,
      absentCount,
      lateCount,
      leaveCount,
      students,
    };
  });

  const markedBatches = batchSummaries.filter((b) => b.marked).length;
  const overallAttendancePct =
    totalMarkedRows > 0
      ? Math.round(((totalPresent + totalLate) / totalMarkedRows) * 100)
      : null;

  return {
    date,
    todayDate,
    totalBatches: batchSummaries.length,
    markedBatches,
    totalPresent,
    totalAbsent,
    totalLate,
    totalLeave,
    overallAttendancePct,
    batches: batchSummaries,
  };
}
