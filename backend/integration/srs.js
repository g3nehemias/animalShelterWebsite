// Section 6 column names and PostgreSQL type mappings. Each line starts with its table name.
export const srsColumns = {
  users: 'user_id:int full_name:v100 email:v255 phone:v20 password_hash:v255 role:v30',
  staff: 'staff_id:int user_id:int position:v100 employment_status:v30',
  animals: 'animal_id:int name:v100 species:v50 breed:v100 age:int gender:v20 admission_date:date adoption_status:v30',
  adoption_applications: 'application_id:int user_id:int animal_id:int application_date:date application_status:v30 additional_information:text',
  medical_records: 'medical_record_id:int animal_id:int veterinarian_id:int examination_date:date diagnosis:text vaccination_details:text medication_details:text',
  medical_appointments: 'appointment_id:int animal_id:int veterinarian_id:int appointment_date:timestamp appointment_status:v30 appointment_reason:text appointment_outcome:text',
  animal_care_records: 'care_record_id:int animal_id:int staff_id:int record_date:date behavioral_assessment:text feeding_information:text dietary_restrictions:text followup_care:text',
  animal_weight_records: 'weight_record_id:int animal_id:int staff_id:int measurement_date:date weight_value:decimal',
  inventory: 'inventory_id:int item_name:v100 item_description:text quantity:int last_updated:timestamp',
  staff_schedules: 'schedule_id:int staff_id:int shift_date:date start_time:time end_time:time',
};

export const srsForeignKeys = [
  'staff.user_id->users.user_id',
  'adoption_applications.user_id->users.user_id',
  'adoption_applications.animal_id->animals.animal_id',
  'medical_records.animal_id->animals.animal_id',
  'medical_records.veterinarian_id->staff.staff_id',
  'medical_appointments.animal_id->animals.animal_id',
  'medical_appointments.veterinarian_id->staff.staff_id',
  'animal_care_records.animal_id->animals.animal_id',
  'animal_care_records.staff_id->staff.staff_id',
  'animal_weight_records.animal_id->animals.animal_id',
  'animal_weight_records.staff_id->staff.staff_id',
  'staff_schedules.staff_id->staff.staff_id',
];

const postgresTypes = {
  int: 'integer',
  timestamp: 'timestamp(3) with time zone',
  time: 'time(0) without time zone',
  decimal: 'numeric(6,2)',
};

export const expectedSrsColumns = Object.entries(srsColumns).flatMap(([table, columns]) =>
  columns.split(' ').map((entry) => {
    const [name, type] = entry.split(':');
    const postgresType = type.startsWith('v') ? `character varying(${type.slice(1)})` : postgresTypes[type] ?? type;
    return `${table}.${name}:${postgresType}`;
  }),
);

export const expectedPrimaryKeys = [
  'contact_inquiries.inquiry_id',
  ...Object.entries(srsColumns).map(([table, columns]) => `${table}.${columns.split(':')[0]}`),
  '_prisma_migrations.id',
  'adoption_appointments.appointment_id',
  'audit_logs.audit_id',
  'password_reset_tokens.token_hash',
  'sessions.session_id_hash',
  'favorite_animals.user_id',
  'favorite_animals.animal_id',
  'volunteer_applications.application_id',
  'volunteer_opportunities.opportunity_id',
  'volunteer_assignments.assignment_id',
];
