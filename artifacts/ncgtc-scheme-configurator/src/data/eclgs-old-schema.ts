import type { SchemeDataTableDefinition, SchemeFieldDefinition } from '@/store/schema';

const legacyDefinitions = `egs_intirim_final_claim|Interim / Final Claim|Claim_ID int AI PK|Date_of_claim datetime|Claim_Type varchar(20)|NPA_ID int|CGPAN varchar(15)|APP_REF varchar(15)|MEMBER_ID varchar(12)|OS_as_on_claim_date decimal(17,2)|amount_default decimal(17,2)|Maker_USR_ID varchar(12)|Declaration_Flag varchar(2)|Checker_USR_ID varchar(12)|Checker_Date datetime|Created_By varchar(12)|Creation_Dt datetime|Status varchar(20)|Remark varchar(200)|Update_By varchar(12)|Update_Dt datetime|N_MAKER_ID varchar(11)|N_MAKER_DATE datetime|N_MAKER_STATUS varchar(50)|N_MAKER_REMARK varchar(750)|N_CHECKER_ID varchar(11)|N_CHECKER_DATE datetime|N_CHECKER_STATUS varchar(20)|N_CHECKER_REMARK varchar(750)|N_AUDITOR_ID varchar(11)|N_AUDITOR_DATE datetime|N_AUDITOR_STATUS varchar(20)|N_AUDITOR_REMARK varchar(250)|LEGAL_CHARGES decimal(17,2)|Change_security_type varchar(200)|NCGTC_Date_of_Intimation datetime|Reason_for_Change varchar(200)|BGLCNumber varchar(20)|OS_AS_ON_CLAIM_NPA decimal(17,2)|RECOVERYAFTERNPA decimal(17,2)|BGLCInvocation_date datetime|Guar_Sanction_Security_Value decimal(17,2)|InterestofNCGTC varchar(5)|HowSecuredRemarks varchar(45)|UnitMudraPAN varchar(10)|VoterIDNumber varchar(20)|LagalInitiated varchar(55)|LagalAction varchar(50)|PARENT_LOAN_ACC text|REF_NUMBER varchar(100)|CREDIT_BUREAU varchar(100)|MAKER_OS_AS_ON_CLAIM_NPA decimal(17,2)|MAKER_RECOVERY_AFTER_NPA decimal(17,2)|MAKER_OS_as_on_claim decimal(17,2)|MAKER_amount_default decimal(17,2)|PENALTY_AMOUNT decimal(17,2)|ELIGIBLE_AMOUNT decimal(17,2)|FINAL_ELIGIBLE_AMOUNT decimal(17,2)|MLI_PRINCIPLE_OS_AMT decimal(17,2)|MLI_INTEREST_AMT decimal(17,2)|MLI_OTHER_CHARGES decimal(17,2)|PRINCIPLE_OS_WITH_INTEREST_BY_SYS decimal(17,2)|PRINCIPLE_OS_WITH_INTEREST_BY_MLI decimal(17,2)|Release_Security varchar(5)|additional_facility varchar(5)|additional_facility_sanction_date datetime|additional_facility_sanction_amount decimal(17,2)|MAX_BUREAU_OS decimal(17,2)|NEW_ELIGIBLE_AMOUNT decimal(17,2)|PROVISIONAL_CLAIM_AMT decimal(17,2)|Tenure_Loan_Interest decimal(17,2)|MLI_CHECKER_FIRST_APPROVED_DATE datetime|Is_standardization varchar(15)|REGULATORY_PKG_AVAILED varchar(5)|checked_box_remark varchar(1000)|Reason_chk_box_1 varchar(500)|Reason_chk_box_2 varchar(255)|Reason_chk_box_3 varchar(500)|Reason_chk_box_4 varchar(500)|Revised_Recovery_Amount decimal(17,2)|mem_bnk_prefix varchar(4)
egs_npa_marking|NPA Marking|NPA_ID int|Date_of_NPA datetime|CGPAN varchar(15)|APP_REF varchar(15)|MEMBER_ID varchar(15)|Disbursed_Date datetime|Disbursed_Amount varchar(15)|Reason_NPA varchar(500)|OS_NPA_DATE decimal(17,2)|Loan_Type varchar(15)|Security_Charged varchar(15)|Security_Created_Date datetime|Reason_of_Not_charging_Security varchar(200)|Exempted varchar(15)|Value_of_security varchar(15)|Maker_USR_ID varchar(50)|NPA_Marking_Date varchar(20)|Checker_USR_ID varchar(50)|Checker_Date varchar(20)|Creation_Dt varchar(20)|Update_Dt varchar(20)|Update_By varchar(15)|Status varchar(15)|Remark varchar(500)|Is_standardization varchar(15)|UPLOAD_ID varchar(100)|RECORED_ID varchar(15)|NPA_Penalty_Flag varchar(15)|NPA_DIFF_DATE varchar(15)
egs_npa_standardization|NPA Standardization|NPS_SID int|NPA_ID int|MEMBER_ID varchar(12)|CGPAN varchar(20)|Account_UPGRADED varchar(5)|ACCOUNT_UPGRADED_DATE date|UPGRADED_REMARK varchar(500)|Maker_USR_ID varchar(20)|Maker_DATE datetime|Checker_USR_ID varchar(20)|Checker_Date datetime|Status varchar(20)|Remark varchar(500)|N_Accountant_ID varchar(20)|N_Accountant_DATE datetime|N_Accountant_STATUS varchar(50)|N_Accountant_remark varchar(50)|N_Main_Accountant_ID varchar(20)|N_Main_Accountant_DATE datetime|N_Main_Acc_Status varchar(50)|N_Main_Acc_remark varchar(50)
egs_application_detail|New CG Application|APP_ID bigint AI PK|APP_REF_NO varchar(15)|CGPAN varchar(15)|MEM_BNK_ID varchar(4)|MEM_ZNE_ID varchar(4)|MEM_BRN_ID varchar(6)|USR_ID varchar(11)|APP_LOAN_TYPE varchar(2)|APP_SUBMITTED_DT datetime|APP_STATUS varchar(4)|APP_REMARKS text|APP_CREATED_MODIFIED_BY varchar(11)|APP_CREATED_MODIFIED_DT datetime|STATE_CODE varchar(20)|GST_NO varchar(20)|CHIEF_PROMOTER_MOBILE bigint|DPD_STATUS bigint|WC_RATIO bigint|TC_RATIO bigint|BORROWER_GST_FLAG varchar(5)|APP_EXPIRY_DT datetime|APP_APPROVED_AMOUNT decimal(15,2)|APP_APPROVED_DATE_TIME datetime|TOTALMICOLLATSEC_AMT decimal(15,2)|TYPE_OF_UPLOAD_DATA varchar(50)|APP_INELIG_NOT_CVRD_DECL_FLAG varchar(5)|MOVCOLLATERATLSECURITY_AMT decimal(15,2)|APP_IS_PRIMARY_SECURITY varchar(5)|DBR_AMOUNT decimal(15,2)|PMR_UDYOG_ADHAR_NO varchar(12)|PMR_BANK_ACCOUNT_NO varchar(25)|PMR_CHIEF_IT_PAN varchar(10)|PMR_CHIEF_GENDER varchar(4)|PROMOTER_ADHAR_NO varchar(12)|BORROWER_GSTNO varchar(15)|TRM_AMOUNT_SANCTIONED_DT datetime|TRM_AMOUNT_SANCTIONED decimal(18,2)|TRM_TENURE varchar(4)|TRM_INTEREST_RATE decimal(5,2)|TRM_REPAYMENT_MORATORIUM varchar(4)|TRM_CREDIT_TO_GUARANTEE decimal(15,2)|SSI_UNIT_NAME varchar(100)|SSI_ADDRESS varchar(500)|SSI_CITY varchar(100)|SSI_STATE_NAME varchar(50)|SSI_DISTRICT_NAME varchar(100)|SSI_PINCODE varchar(6)|SSI_UNIT_TYPE varchar(35)|SSI_INDUSTRY_NATURE varchar(200)|SSI_INDUSTRY_SECTOR varchar(200)|SSI_CONSTITUTION varchar(75)|SSI_NO_OF_EMPLOYEES bigint|SSI_PROJECTED_SALES_TURNOVER decimal(15,2)|SSI_IT_PAN varchar(10)|SSI_TYPE_OF_ACTIVITY varchar(500)|SSI_EXISTING_OUTSTANDING_AMT decimal(15,2)|SSI_MICRO_ENTERPRISE varchar(1)|PMO_MUDRA_FLAG varchar(5)|MUDRA_TYPE varchar(50)|MUDRA_ITPAN_FLAG varchar(5)|UPLOAD_ID varchar(100)|RECORED_ID bigint|UPDATE_REMARK varchar(500)|PURPOSE_OF_EXISTING_LOAN varchar(75)|INDIVIDUALS_LOAN_CERTIFICATE varchar(2)|FUNDBASED_AMOUNT decimal(15,2)|NONFUNDBASED_AMOUNT decimal(15,2)|mliNOCCheck varchar(5)|TRMLIOS decimal(15,2)|ESCROWACCOUNT varchar(5)|additional_certificate varchar(5)|MUDRA_RESTRUCTURED_CGPAN varchar(20)|existing_lender varchar(100)|BUREAUOSDATE varchar(20)|MLIOSDATE varchar(10)|VoterIDNumber varchar(20)|MLI_NFB_OS_AMT decimal(15,2)|CommissionBGLC decimal(3,2)|CashMargin decimal(3,2)|EqalContributionCheck varchar(5)|ContributionAmt decimal(15,2)
egs_extension_guarantee_details|Extension Guarantee Details|ID bigint AI PK|MEM_BNK_ID varchar(4)|MEM_ZNE_ID varchar(4)|MEM_BRN_ID varchar(4)|CGPAN varchar(15)|ITPAN varchar(20)|UNIT_NAME varchar(100)|LOAN_ACC_NO varchar(25)|EXISTING_APPROVED_AMT decimal(15,2)|OPTION_TYPE varchar(10)|NEW_BUREAU_OS decimal(17,2)|NEW_MLI_OS decimal(17,2)|NEW_APPROVED_AMT varchar(97)|NEW_DPD varchar(10)|NEW_TENURE varchar(10)|NEW_MORATORIUM varchar(10)|NEW_LOAN_ACC_NO varchar(20)|NOC_FLAG varchar(10)|NEW_APPROVED_DATE varchar(97)|VoterIDNumber varchar(20)|SANCTIONED_DATE varchar(97)|FUNDBASED_AMOUNT decimal(17,2)|NON_FUNDBASED_AMOUNT varchar(97)|PMO_MUDRA_FLAG varchar(10)|Loan_Account_number_by_MLI_B varchar(97)|MLINFBOS decimal(17,2)|commissionBGLC decimal(2,2)|cashMargin int|ContributionAmt decimal(15,2)|EqalContributionCheck varchar(5)|INSERTED_BY varchar(20)|INSERTED_DT varchar(97)|UNIQUE_ID varchar(97)|UPLOAD_ID varchar(97)|RECORED_ID varchar(10)
egs_payment_details|Payment Details|P_ID int AI PK|CGPAN varchar(15)|MEMBER_ID varchar(12)|Date_of_claim datetime|NPA_ID int|Claim_ID int|OS_as_on_claim_date decimal(17,2)|amount_default decimal(17,2)|BGLCNumber varchar(20)|PAYMENT_TYPE varchar(20)|PAYMENT_MODE varchar(7)|FINAL_PAYOUT_DATE datetime|ACUTAL_PAYOUT decimal(17,2)|PAYMENT_REFERENCE varchar(25)|N_Accountant_ID varchar(20)|N_Accountant_DATE datetime|N_Accountant_STATUS varchar(10)|N_Main_Accountant_ID varchar(20)|N_Main_Accountant_DATE datetime|N_Main_Accountant_STATUS varchar(10)|N_Main_Accountant_remark varchar(45)|UPLOAD_ID varchar(100)|RECORED_ID bigint|PAYMENT_ADVISE_NO varchar(45)|MAKER_OS_AS_ON_CLAIM decimal(17,2)|FINAL_ELIGIBLE_AMOUNT decimal(17,2)|CLAIM_TYPE varchar(25)`;

const workflowByTable: Record<string, string> = {
  egs_application_detail: 'New CG Application',
  egs_extension_guarantee_details: 'Extension Guarantee Details',
  egs_npa_marking: 'NPA Marking',
  egs_npa_standardization: 'NPA Standardization',
  egs_intirim_final_claim: 'Interim / Final Claim',
  egs_payment_details: 'Payment Details',
};

export const eclgsOldDataTables: SchemeDataTableDefinition[] = legacyDefinitions
  .split('\n')
  .map((line) => {
    const [name, workflow, ...definitions] = line.split('|');
    const columns = definitions.map((definition) => {
      const [columnName, ...declaredTypeParts] = definition.trim().split(/\s+/);
      const declaredType = declaredTypeParts.join(' ');
      const autoIncrement = /\bAI\b/i.test(declaredType);
      const primaryKey = /\bPK\b/i.test(declaredType);
      const mysqlType = declaredType.replace(/\b(?:AI|PK)\b/gi, '').trim();
      return { name: columnName, mysqlType, primaryKey, autoIncrement };
    });
    return { name, workflow: workflowByTable[name] || workflow, columns };
  });

export const eclgsOldWorkflows = eclgsOldDataTables.map((table) => table.workflow);
export const eclgsOldInternalTables = ['bank_master', 'member_info', 'user_info (authentication data excluded)'];

function fieldType(columnName: string, mysqlType: string): SchemeFieldDefinition['type'] {
  if (/^datetime\b/i.test(mysqlType)) return 'DateTime';
  if (/^date\b/i.test(mysqlType)) return 'Date';
  if (/^decimal\b|^(float|double)\b/i.test(mysqlType)) {
    return /(amount|_amt\b|\bos\b|payout|eligible|recovery|charges|value|sanction|sales|contribution|fundbase|collat|penalty|default)/i.test(columnName)
      ? 'Currency'
      : 'Decimal';
  }
  if (/^(int|bigint|smallint|mediumint|tinyint)\b/i.test(mysqlType)) {
    return /(mobile|phone|pincode)/i.test(columnName) ? 'Text' : 'Number';
  }
  const textLength = mysqlType.match(/^varchar\((\d+)\)/i);
  return /^text\b/i.test(mysqlType) || (textLength && Number(textLength[1]) > 255) ? 'Long Text' : 'Text';
}

function readableColumnName(columnName: string): string {
  return columnName
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .replace(/_/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function createEclgsOldFields(): SchemeFieldDefinition[] {
  return eclgsOldDataTables.flatMap((table) => table.columns
    .filter((column) => !column.autoIncrement)
    .map((column) => {
      const type = fieldType(column.name, column.mysqlType);
      const maxLength = column.mysqlType.match(/^varchar\((\d+)\)/i)?.[1];
      const key = `${table.name}__${column.name}`.toLowerCase();
      return {
        id: `eclgs-old-${key.replace(/[^a-z0-9]+/g, '-')}`,
        key,
        label: readableColumnName(column.name),
        type,
        requirement: 'Optional',
        description: `Legacy column ${table.name}.${column.name} (${column.mysqlType}).`,
        validation: '',
        flow: table.workflow,
        customValidation: maxLength ? `at most ${maxLength} characters` : '',
        sourceTable: table.name,
        sourceColumn: column.name,
        sourceType: column.mysqlType,
      } satisfies SchemeFieldDefinition;
    }));
}
