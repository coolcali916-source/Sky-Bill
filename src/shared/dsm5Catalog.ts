import type {
  ClaimTreatmentPlan,
  Dsm5CodeEntry,
  TreatmentPlanPhase,
} from '../types/skybill.ts';

export const DSM5_CATEGORIES = [
  'Trauma & Stressor-Related',
  'Depressive Disorders',
  'Anxiety Disorders',
  'Obsessive-Compulsive & Related',
  'Bipolar & Related',
  'Sleep-Wake Disorders',
  'Substance-Related & Addictive',
  'Neurodevelopmental',
  'Somatic, Personality & Clinical Focus',
] as const;

export const DEFAULT_DSM5_CATALOG: Dsm5CodeEntry[] = [
  // Trauma & Stressor-Related
  {
    code: 'F43.10',
    dsm5Label: 'Posttraumatic Stress Disorder (PTSD), unspecified',
    category: 'Trauma & Stressor-Related',
    modality: 'Cognitive Processing Therapy (CPT) / Trauma-Focused CBT',
    measurementTool: 'PCL-5',
    defaultFrequency: 'Weekly (45–60 min)',
    coreGoals: [
      'Reduce intrusive memories, hyperarousal, and trauma-related avoidance symptoms by >=30% on PCL-5.',
      'Restore functional sleep, emotional regulation, and daily occupational/family engagement.',
      'Build sustainable grounding and cognitive restructuring skills for trauma triggers.',
    ],
    coreInterventions: [
      'Trauma psychoeducation, grounding/distress tolerance, and safety stabilization',
      'Cognitive Processing Therapy (stuck points, impact statement, challenging trauma beliefs)',
      'Gradual in-vivo approach to avoided cues and relapse prevention planning',
    ],
    dischargeCriteria: 'PCL-5 score below clinical threshold (<31) or >=50% reduction sustained across 2 consecutive sessions with independent relapse-prevention plan.',
  },
  {
    code: 'F43.11',
    dsm5Label: 'Posttraumatic Stress Disorder (PTSD), acute',
    category: 'Trauma & Stressor-Related',
    modality: 'Trauma-Focused CBT / Prolonged Exposure (PE)',
    measurementTool: 'PCL-5',
    defaultFrequency: 'Weekly (45–60 min)',
    coreGoals: [
      'Stabilize acute post-traumatic stress reactions and prevent chronic PTSD progression.',
      'Decrease acute hypervigilance, nightmares, and physiological reactivity to trauma reminders.',
      'Re-establish daily routine and adaptive social/military support utilization.',
    ],
    coreInterventions: [
      'Acute symptom stabilization, diaphragmatic breathing, and sleep hygiene coaching',
      'Structured trauma narrative processing and cognitive reframing of threat appraisals',
      'Graduated re-engagement in safe avoided activities and trigger management',
    ],
    dischargeCriteria: 'Resolution of acute intrusion/hyperarousal criteria and return to baseline daily functioning.',
  },
  {
    code: 'F43.12',
    dsm5Label: 'Posttraumatic Stress Disorder (PTSD), chronic',
    category: 'Trauma & Stressor-Related',
    modality: 'CPT / Prolonged Exposure (PE) & Trauma-Focused CBT',
    measurementTool: 'PCL-5',
    defaultFrequency: 'Weekly (45–60 min)',
    coreGoals: [
      'Achieve clinically meaningful PCL-5 reduction (>=15 points) across intrusion, avoidance, and hyperarousal clusters.',
      'Modify trauma-related beliefs around safety, trust, power/control, esteem, and intimacy.',
      'Increase tolerance of distressing memories without emotional numbing or avoidance.',
    ],
    coreInterventions: [
      'Phase-based stabilization, affect regulation, and safety planning',
      'Structured CPT modules or imaginal/in-vivo exposure targeting core trauma themes',
      'Relapse prevention, trigger rehearsal, and long-term maintenance planning',
    ],
    dischargeCriteria: 'Sustained PCL-5 improvement, consistent use of cognitive/grounding skills, and documented maintenance plan.',
  },
  {
    code: 'F43.0',
    dsm5Label: 'Acute Stress Disorder',
    category: 'Trauma & Stressor-Related',
    modality: 'Brief Trauma-Focused CBT & Crisis Stabilization',
    measurementTool: 'PCL-5 / SUDs',
    defaultFrequency: 'Weekly (45–60 min)',
    coreGoals: [
      'Reduce acute dissociative, intrusive, and arousal symptoms within 30 days of stressor.',
      'Restore sleep continuity and immediate emotional safety.',
      'Prevent progression to Posttraumatic Stress Disorder.',
    ],
    coreInterventions: [
      'Psychoeducation on normal acute stress responses and grounding routines',
      'Brief cognitive restructuring of catastrophic appraisals',
      'Safe behavioral activation and support network mobilization',
    ],
    dischargeCriteria: 'Marked reduction in acute stress symptoms and restored ability to manage daily responsibilities.',
  },
  {
    code: 'F43.21',
    dsm5Label: 'Adjustment Disorder with depressed mood',
    category: 'Trauma & Stressor-Related',
    modality: 'Solution-Focused Brief Therapy & CBT',
    measurementTool: 'PHQ-9',
    defaultFrequency: 'Weekly (45 min)',
    coreGoals: [
      'Reduce stressor-related depressed mood, tearfulness, and hopelessness to PHQ-9 < 5.',
      'Develop adaptive problem-solving and coping responses to identifiable life/military transitions.',
      'Rebuild daily behavioral activation and supportive social routines.',
    ],
    coreInterventions: [
      'Stressor appraisal, emotional validation, and structured problem-solving',
      'Behavioral activation scheduling and cognitive reframing of negative self-talk',
      'Transition resilience planning and future stressor inoculation',
    ],
    dischargeCriteria: 'PHQ-9 < 5 with demonstrated coping mastery around precipitating stressor.',
  },
  {
    code: 'F43.22',
    dsm5Label: 'Adjustment Disorder with anxiety',
    category: 'Trauma & Stressor-Related',
    modality: 'CBT & Stress Inoculation Training',
    measurementTool: 'GAD-7',
    defaultFrequency: 'Weekly (45 min)',
    coreGoals: [
      'Decrease situational nervousness, worry, and physiological tension to GAD-7 < 5.',
      'Master practical relaxation and cognitive coping tools for transition stressors.',
      'Restore confident occupational and family functioning.',
    ],
    coreInterventions: [
      'Stress inoculation, progressive muscle relaxation, and paced breathing',
      'Cognitive restructuring of situational threat and uncertainty intolerance',
      'Action-oriented problem solving and coping rehearsal',
    ],
    dischargeCriteria: 'GAD-7 < 5 and stable adaptive coping with life/duty stressors.',
  },
  {
    code: 'F43.23',
    dsm5Label: 'Adjustment Disorder with mixed anxiety and depressed mood',
    category: 'Trauma & Stressor-Related',
    modality: 'CBT & Problem-Solving Therapy',
    measurementTool: 'PHQ-9 & GAD-7',
    defaultFrequency: 'Weekly (45 min)',
    coreGoals: [
      'Reduce combined anxious and depressive distress by >=50% on PHQ-9 and GAD-7.',
      'Improve daily coping flexibility, sleep regularity, and role functioning.',
      'Establish proactive relapse prevention for upcoming life transitions.',
    ],
    coreInterventions: [
      'Integrated mood/worry monitoring and stress management psychoeducation',
      'Cognitive restructuring paired with structured behavioral activation',
      'Coping skills consolidation and discharge transition planning',
    ],
    dischargeCriteria: 'PHQ-9 and GAD-7 both in minimal range (<5) with restored baseline functioning.',
  },
  {
    code: 'F43.20',
    dsm5Label: 'Adjustment Disorder, unspecified',
    category: 'Trauma & Stressor-Related',
    modality: 'Brief Integrative CBT & Supportive Counseling',
    measurementTool: 'PHQ-9 / GAD-7',
    defaultFrequency: 'Weekly (45 min)',
    coreGoals: [
      'Alleviate clinically significant emotional/behavioral distress tied to recent stressor.',
      'Strengthen adaptive coping strategies and personal support engagement.',
      'Return to pre-stressor level of occupational and relational functioning.',
    ],
    coreInterventions: [
      'Stressor clarification, psychoeducation, and goal prioritization',
      'Targeted CBT coping skills and structured problem-solving',
      'Progress consolidation and maintenance planning',
    ],
    dischargeCriteria: 'Resolution of acute adjustment distress and sustained adaptive functioning.',
  },
  {
    code: 'F43.81',
    dsm5Label: 'Prolonged Grief Disorder',
    category: 'Trauma & Stressor-Related',
    modality: 'Complicated Grief Therapy (CGT) & CBT',
    measurementTool: 'PG-13 / PHQ-9',
    defaultFrequency: 'Weekly (45–60 min)',
    coreGoals: [
      'Integrate loss into ongoing life narrative while reducing persistent yearning and functional impairment.',
      'Re-engage in meaningful activities, relationships, and future-oriented goals.',
      'Reduce grief-related avoidance and secondary depressive symptoms.',
    ],
    coreInterventions: [
      'Grief psychoeducation, dual-process coping, and supportive processing',
      'Structured remembrance/integration work and challenging grief-related guilt',
      'Values-based behavioral re-engagement and anniversary coping plan',
    ],
    dischargeCriteria: 'Improved daily functioning, decreased grief-related avoidance, and meaningful life re-engagement.',
  },

  // Depressive Disorders
  {
    code: 'F32.0',
    dsm5Label: 'Major Depressive Disorder, single episode, mild',
    category: 'Depressive Disorders',
    modality: 'Cognitive Behavioral Therapy (CBT) & Behavioral Activation',
    measurementTool: 'PHQ-9',
    defaultFrequency: 'Weekly (45 min)',
    coreGoals: [
      'Achieve symptom remission (PHQ-9 < 5) and restore consistent daily energy and motivation.',
      'Identify and reframe depressive automatic thoughts using structured thought records.',
      'Maintain regular pleasant and mastery-oriented weekly activities.',
    ],
    coreInterventions: [
      'Depression psychoeducation and weekly mood-activity tracking',
      'Behavioral activation scheduling and cognitive distortion restructuring',
      'Early warning sign identification and relapse prevention toolkit',
    ],
    dischargeCriteria: 'PHQ-9 < 5 for 2+ consecutive reviews with independent behavioral activation routine.',
  },
  {
    code: 'F32.1',
    dsm5Label: 'Major Depressive Disorder, single episode, moderate',
    category: 'Depressive Disorders',
    modality: 'CBT & Behavioral Activation (BA)',
    measurementTool: 'PHQ-9',
    defaultFrequency: 'Weekly (45–60 min)',
    coreGoals: [
      'Reduce depressive symptom severity by >=50% on PHQ-9 (target < 5).',
      'Improve sleep quality, concentration, and occupational/family task completion.',
      'Replace depressive rumination and withdrawal with active cognitive/behavioral coping.',
    ],
    coreInterventions: [
      'Safety monitoring, routine stabilization, and structured activity scheduling',
      'Cognitive restructuring of core negative schemas and rumination interruption',
      'Problem-solving skills and written depression relapse-prevention plan',
    ],
    dischargeCriteria: 'PHQ-9 in minimal range (<5), no suicidal ideation, and sustained daily functioning.',
  },
  {
    code: 'F32.2',
    dsm5Label: 'Major Depressive Disorder, single episode, severe without psychotic features',
    category: 'Depressive Disorders',
    modality: 'Intensive CBT, Behavioral Activation & Care Coordination',
    measurementTool: 'PHQ-9 & C-SSRS',
    defaultFrequency: '1–2x Weekly (45–60 min)',
    coreGoals: [
      'Ensure ongoing safety with zero self-harm behaviors and active collaborative safety plan.',
      'Reduce severe depressive symptoms from severe to mild/remission range on PHQ-9.',
      'Coordinate medication evaluation/adherence as clinically indicated and rebuild core daily functioning.',
    ],
    coreInterventions: [
      'Collaborative safety planning, risk monitoring (C-SSRS), and crisis resource mapping',
      'Graded behavioral activation starting with foundational daily self-care tasks',
      'Cognitive therapy for hopelessness/worthlessness and multidisciplinary care coordination',
    ],
    dischargeCriteria: 'Sustained safety, PHQ-9 <= 6, functional stability, and stepped-down maintenance plan.',
  },
  {
    code: 'F32.9',
    dsm5Label: 'Major Depressive Disorder, single episode, unspecified',
    category: 'Depressive Disorders',
    modality: 'CBT & Behavioral Activation',
    measurementTool: 'PHQ-9',
    defaultFrequency: 'Weekly (45 min)',
    coreGoals: [
      'Clarify symptom profile and reduce depressive distress by >=50% on PHQ-9.',
      'Increase daily engagement in valued activities and social connection.',
      'Develop cognitive flexibility and relapse prevention strategies.',
    ],
    coreInterventions: [
      'Comprehensive diagnostic review and baseline PHQ-9 tracking',
      'Behavioral activation and cognitive restructuring exercises',
      'Maintenance planning and coping skill consolidation',
    ],
    dischargeCriteria: 'PHQ-9 < 5 and consistent independent use of mood-regulation skills.',
  },
  {
    code: 'F33.0',
    dsm5Label: 'Major Depressive Disorder, recurrent, mild',
    category: 'Depressive Disorders',
    modality: 'CBT & Mindfulness-Based Cognitive Therapy (MBCT)',
    measurementTool: 'PHQ-9',
    defaultFrequency: 'Weekly (45 min)',
    coreGoals: [
      'Resolve current depressive episode (PHQ-9 < 5) and lengthen wellness intervals.',
      'Identify personal prodromal cues of depressive recurrence early.',
      'Sustain daily protective lifestyle and cognitive hygiene routines.',
    ],
    coreInterventions: [
      'Recurrence history mapping and early-warning action plan creation',
      'CBT thought balancing paired with mindfulness/decentering from rumination',
      'Booster relapse-prevention rehearsal and tapering schedule',
    ],
    dischargeCriteria: 'PHQ-9 < 5 with written recurrence-prevention plan tested across sessions.',
  },
  {
    code: 'F33.1',
    dsm5Label: 'Major Depressive Disorder, recurrent, moderate',
    category: 'Depressive Disorders',
    modality: 'CBT, Behavioral Activation & Relapse Prevention',
    measurementTool: 'PHQ-9',
    defaultFrequency: 'Weekly (45–60 min)',
    coreGoals: [
      'Achieve >=50% PHQ-9 reduction and restore full occupational/social functioning.',
      'Modify recurrent core beliefs driving depressive episodes.',
      'Implement proactive maintenance plan to reduce future episode frequency.',
    ],
    coreInterventions: [
      'Structured mood monitoring, behavioral activation, and sleep/energy restoration',
      'Core-belief cognitive restructuring and interpersonal problem-solving',
      'Comprehensive relapse-prevention blueprint with prodromal triggers and action steps',
    ],
    dischargeCriteria: 'Sustained remission (PHQ-9 < 5) and mastery of early-intervention relapse plan.',
  },
  {
    code: 'F33.2',
    dsm5Label: 'Major Depressive Disorder, recurrent, severe without psychotic features',
    category: 'Depressive Disorders',
    modality: 'Structured CBT, Safety Planning & Care Coordination',
    measurementTool: 'PHQ-9 & C-SSRS',
    defaultFrequency: '1–2x Weekly (45–60 min)',
    coreGoals: [
      'Maintain safety stability with regular C-SSRS monitoring and crisis protocol adherence.',
      'Reduce severe recurrent depressive burden into mild/remitted PHQ-9 range.',
      'Build resilient daily routines and coordinate prescriber support when indicated.',
    ],
    coreInterventions: [
      'Safety planning, crisis coping cards, and symptom stabilization',
      'Stepwise behavioral activation and cognitive restructuring for hopelessness',
      'Long-term relapse-prevention plan and booster transition framework',
    ],
    dischargeCriteria: 'Sustained safety, significant PHQ-9 drop, and stable stepped-down care plan.',
  },
  {
    code: 'F34.1',
    dsm5Label: 'Persistent Depressive Disorder (Dysthymia)',
    category: 'Depressive Disorders',
    modality: 'CBT / Acceptance & Commitment Therapy (ACT)',
    measurementTool: 'PHQ-9',
    defaultFrequency: 'Weekly (45 min)',
    coreGoals: [
      'Reduce chronic low mood, fatigue, and self-criticism by >=40% on PHQ-9.',
      'Increase values-driven daily behaviors despite fluctuating mood states.',
      'Build durable self-compassion and cognitive defusion habits.',
    ],
    coreInterventions: [
      'Values clarification, behavioral activation, and energy pacing',
      'ACT cognitive defusion and restructuring of chronic pessimistic schemas',
      'Long-term mood maintenance and relapse-prevention planning',
    ],
    dischargeCriteria: 'Sustained mood elevation, improved life satisfaction, and consistent self-management routines.',
  },

  // Anxiety Disorders
  {
    code: 'F41.1',
    dsm5Label: 'Generalized Anxiety Disorder (GAD)',
    category: 'Anxiety Disorders',
    modality: 'Cognitive Behavioral Therapy (CBT) & Applied Relaxation',
    measurementTool: 'GAD-7',
    defaultFrequency: 'Weekly (45 min)',
    coreGoals: [
      'Reduce excessive uncontrollable worry and somatic tension to GAD-7 < 5.',
      'Increase tolerance of uncertainty without reassurance-seeking or avoidance.',
      'Master daily somatic downregulation (breathing, progressive muscle relaxation).',
    ],
    coreInterventions: [
      'Worry psychoeducation, worry-time scheduling, and somatic relaxation training',
      'Cognitive restructuring of probability overestimation and catastrophizing',
      'Behavioral experiments targeting intolerance of uncertainty and relapse prevention',
    ],
    dischargeCriteria: 'GAD-7 < 5 for 2 consecutive reviews and independent worry-management practice.',
  },
  {
    code: 'F41.0',
    dsm5Label: 'Panic Disorder',
    category: 'Anxiety Disorders',
    modality: 'CBT with Interoceptive & In-Vivo Exposure',
    measurementTool: 'PDSS / GAD-7',
    defaultFrequency: 'Weekly (45–60 min)',
    coreGoals: [
      'Eliminate or sharply reduce unexpected panic attacks and anticipatory fear.',
      'Discontinue safety behaviors and situational avoidance linked to panic cues.',
      'Correct catastrophic misinterpretations of normal physiological sensations.',
    ],
    coreInterventions: [
      'Panic cycle psychoeducation and breathing retraining',
      'Cognitive restructuring of catastrophic bodily interpretations',
      'Graduated interoceptive and in-vivo exposure hierarchy with relapse prevention',
    ],
    dischargeCriteria: 'Zero or minimal panic episodes, reduced anticipatory anxiety, and freedom from avoidance.',
  },
  {
    code: 'F40.10',
    dsm5Label: 'Social Anxiety Disorder (Social Phobia)',
    category: 'Anxiety Disorders',
    modality: 'CBT with Behavioral Experiments & Social Exposure',
    measurementTool: 'SPIN / GAD-7',
    defaultFrequency: 'Weekly (45 min)',
    coreGoals: [
      'Decrease fear of negative evaluation and social avoidance in work/personal settings.',
      'Shift attentional focus outward during social interactions and reduce safety behaviors.',
      'Complete graduated real-world social exposures with reduced distress.',
    ],
    coreInterventions: [
      'Social anxiety model psychoeducation and identification of safety behaviors',
      'Cognitive restructuring of mind-reading and spotlight-effect distortions',
      'Structured social exposure hierarchy and post-event rumination management',
    ],
    dischargeCriteria: 'Clinically meaningful drop in social distress and routine participation in target social domains.',
  },
  {
    code: 'F40.00',
    dsm5Label: 'Agoraphobia',
    category: 'Anxiety Disorders',
    modality: 'CBT with Graduated In-Vivo Exposure',
    measurementTool: 'GAD-7 / Fear Hierarchy',
    defaultFrequency: 'Weekly (45–60 min)',
    coreGoals: [
      'Expand independent mobility across previously avoided public/transit environments.',
      'Reduce anticipatory fear and reliance on safety companions or escape rituals.',
      'Build confidence managing anxiety spikes in open or crowded settings.',
    ],
    coreInterventions: [
      'Fear hierarchy construction and cognitive preparation for feared outcomes',
      'Systematic graduated in-vivo exposures without safety-behavior reliance',
      'Maintenance exposure plan and setback recovery strategies',
    ],
    dischargeCriteria: 'Independent completion of top hierarchy activities with manageable anxiety.',
  },
  {
    code: 'F40.298',
    dsm5Label: 'Specific Phobia',
    category: 'Anxiety Disorders',
    modality: 'Exposure-Based CBT',
    measurementTool: 'SUDs / Fear Hierarchy',
    defaultFrequency: 'Weekly (45 min)',
    coreGoals: [
      'Achieve habituation and marked fear reduction toward target phobic stimulus.',
      'Eliminate functional avoidance interfering with daily or occupational duties.',
      'Retain self-directed exposure strategies to prevent fear return.',
    ],
    coreInterventions: [
      'Phobia psychoeducation and SUDS exposure hierarchy design',
      'Systematic graduated exposure (imaginal and in-vivo) with response prevention',
      'Relapse prevention and generalized mastery rehearsal',
    ],
    dischargeCriteria: 'Tolerates phobic cue with low SUDS (<30/100) and minimal avoidance.',
  },
  {
    code: 'F41.9',
    dsm5Label: 'Anxiety Disorder, unspecified',
    category: 'Anxiety Disorders',
    modality: 'CBT & Physiological Downregulation',
    measurementTool: 'GAD-7',
    defaultFrequency: 'Weekly (45 min)',
    coreGoals: [
      'Clarify anxiety triggers and reduce global anxiety symptoms to GAD-7 < 5.',
      'Build daily physiological calming and cognitive reframing routines.',
      'Decrease anxiety-driven avoidance across daily life domains.',
    ],
    coreInterventions: [
      'Diagnostic clarification, trigger logging, and breathing/relaxation skills',
      'Cognitive restructuring and targeted behavioral approach tasks',
      'Relapse prevention and ongoing maintenance plan',
    ],
    dischargeCriteria: 'GAD-7 < 5 and consistent use of independent anxiety coping tools.',
  },

  // Obsessive-Compulsive & Related
  {
    code: 'F42.2',
    dsm5Label: 'Obsessive-Compulsive Disorder (OCD)',
    category: 'Obsessive-Compulsive & Related',
    modality: 'Exposure and Response Prevention (ERP) & CBT',
    measurementTool: 'Y-BOCS',
    defaultFrequency: 'Weekly (45–60 min)',
    coreGoals: [
      'Reduce daily time spent on obsessions and compulsions by >=40% on Y-BOCS.',
      'Resist overt and mental compulsions/reassurance rituals during exposure tasks.',
      'Increase tolerance of intrusive thoughts without neutralizing behaviors.',
    ],
    coreInterventions: [
      'OCD cycle psychoeducation and ritual/trigger hierarchy mapping',
      'Structured Exposure and Response Prevention (ERP) with homework tracking',
      'Inhibitory learning consolidation and OCD relapse-prevention plan',
    ],
    dischargeCriteria: 'Y-BOCS reduction >=35% with sustained independent ERP mastery.',
  },
  {
    code: 'F45.22',
    dsm5Label: 'Body Dysmorphic Disorder',
    category: 'Obsessive-Compulsive & Related',
    modality: 'CBT for BDD & Mirror/Exposure Retraining',
    measurementTool: 'BDD-YBOCS',
    defaultFrequency: 'Weekly (45–60 min)',
    coreGoals: [
      'Reduce appearance preoccupation, checking rituals, and social avoidance.',
      'Replace appearance-fixated appraisals with neutral, holistic self-perception.',
      'Re-engage in avoided occupational and interpersonal activities.',
    ],
    coreInterventions: [
      'Cognitive restructuring of appearance-based core beliefs',
      'Perceptual/mirror retraining and exposure with ritual prevention',
      'Values-based behavioral activation and relapse prevention',
    ],
    dischargeCriteria: 'Marked decrease in checking rituals and restored daily functioning.',
  },

  // Bipolar & Related
  {
    code: 'F31.81',
    dsm5Label: 'Bipolar II Disorder',
    category: 'Bipolar & Related',
    modality: 'Interpersonal & Social Rhythm Therapy (IPSRT) & CBT',
    measurementTool: 'PHQ-9 / MDQ / Mood Chart',
    defaultFrequency: 'Weekly (45–60 min)',
    coreGoals: [
      'Stabilize circadian/social rhythms (sleep-wake regularity) to prevent mood cycling.',
      'Reduce depressive episode severity and identify early hypomanic warning signs.',
      'Support prescriber collaboration and medication adherence routines.',
    ],
    coreInterventions: [
      'Daily mood & sleep charting and social rhythm metric stabilization',
      'CBT for bipolar depression and early hypomania action planning',
      'Collaborative care coordination with psychiatry and crisis relapse plan',
    ],
    dischargeCriteria: 'Sustained euthymia, stable sleep-wake schedule, and active early-warning action plan.',
  },
  {
    code: 'F31.9',
    dsm5Label: 'Bipolar I Disorder, unspecified',
    category: 'Bipolar & Related',
    modality: 'IPSRT, Psychoeducation & CBT',
    measurementTool: 'Mood Chart / PHQ-9 / ASRM',
    defaultFrequency: 'Weekly (45–60 min)',
    coreGoals: [
      'Maintain mood stability and prevent manic/depressive relapse through routine stabilization.',
      'Implement written early-warning escalation protocol with family/prescriber support.',
      'Enhance coping with life stressors without sleep disruption.',
    ],
    coreInterventions: [
      'Circadian rhythm stabilization, trigger identification, and medication adherence support',
      'Cognitive-behavioral coping for mood shifts and interpersonal stress',
      'Long-term relapse-prevention contract and prescriber coordination',
    ],
    dischargeCriteria: 'Sustained mood stability, reliable sleep routine, and robust relapse protocol.',
  },

  // Sleep-Wake Disorders
  {
    code: 'G47.00',
    dsm5Label: 'Insomnia Disorder (Unspecified Insomnia)',
    category: 'Sleep-Wake Disorders',
    modality: 'Cognitive Behavioral Therapy for Insomnia (CBT-I)',
    measurementTool: 'ISI (Insomnia Severity Index)',
    defaultFrequency: 'Weekly (45 min)',
    coreGoals: [
      'Increase sleep efficiency to >=85% and reduce sleep onset latency/wake after sleep onset.',
      'Reduce Insomnia Severity Index (ISI) score into non-clinical range (<8).',
      'Eliminate conditioned bed-arousal and catastrophic sleep beliefs.',
    ],
    coreInterventions: [
      'Sleep diary tracking, stimulus control, and sleep restriction therapy titration',
      'Cognitive restructuring of dysfunctional beliefs about sleep loss',
      'Sleep hygiene refinement and long-term insomnia relapse prevention',
    ],
    dischargeCriteria: 'ISI < 8, sleep efficiency >=85%, and stable sleep-wake window.',
  },
  {
    code: 'F51.01',
    dsm5Label: 'Primary Insomnia (Insomnia Disorder)',
    category: 'Sleep-Wake Disorders',
    modality: 'Cognitive Behavioral Therapy for Insomnia (CBT-I)',
    measurementTool: 'ISI & Sleep Diary',
    defaultFrequency: 'Weekly (45 min)',
    coreGoals: [
      'Restore consolidated restorative sleep with >=85% sleep efficiency.',
      'Decrease daytime fatigue and pre-sleep cognitive hyperarousal.',
      'Sustain consistent wake time and stimulus-control habits.',
    ],
    coreInterventions: [
      'Baseline sleep diary analysis, stimulus control, and sleep window calibration',
      'Pre-sleep wind-down protocol and cognitive restructuring of sleep worry',
      'Maintenance scheduling and relapse-prevention planning',
    ],
    dischargeCriteria: 'ISI score < 8 with consistent sleep-wake consolidation across 2+ weeks.',
  },
  {
    code: 'F51.5',
    dsm5Label: 'Nightmare Disorder',
    category: 'Sleep-Wake Disorders',
    modality: 'Imagery Rehearsal Therapy (IRT) & Sleep CBT',
    measurementTool: 'Nightmare Log / ISI',
    defaultFrequency: 'Weekly (45 min)',
    coreGoals: [
      'Reduce weekly nightmare frequency and distress intensity by >=50%.',
      'Improve post-awakening grounding and return-to-sleep confidence.',
      'Decrease bedtime avoidance linked to fear of nightmares.',
    ],
    coreInterventions: [
      'Nightmare tracking, grounding skills, and sleep-safety routine',
      'Imagery Rehearsal Therapy (rescripting nightmare narratives and daily daytime rehearsal)',
      'Consolidation and relapse-prevention protocol',
    ],
    dischargeCriteria: 'Marked reduction in nightmare frequency/distress and improved sleep continuity.',
  },

  // Substance-Related & Addictive
  {
    code: 'F10.10',
    dsm5Label: 'Alcohol Use Disorder, mild',
    category: 'Substance-Related & Addictive',
    modality: 'Motivational Enhancement (MET) & CBT Relapse Prevention',
    measurementTool: 'AUDIT-C / Craving Log',
    defaultFrequency: 'Weekly (45 min)',
    coreGoals: [
      'Achieve and maintain patient-defined abstinence or low-risk drinking targets.',
      'Identify high-risk emotional/environmental triggers and deploy urge-surfing strategies.',
      'Build sober coping alternatives for stress, anxiety, and sleep.',
    ],
    coreInterventions: [
      'Motivational interviewing, decisional balance, and drinking-trigger analysis',
      'CBT craving management, drink-refusal skills, and stress coping substitution',
      'Written relapse-prevention plan and recovery support linkage',
    ],
    dischargeCriteria: 'Sustained attainment of alcohol reduction/abstinence goal with active relapse plan.',
  },
  {
    code: 'F10.20',
    dsm5Label: 'Alcohol Use Disorder, moderate or severe',
    category: 'Substance-Related & Addictive',
    modality: 'MET, CBT Relapse Prevention & Recovery Coordination',
    measurementTool: 'AUDIT-C / TLFB',
    defaultFrequency: '1–2x Weekly (45–60 min)',
    coreGoals: [
      'Establish safe sustained abstinence with medical coordination as indicated.',
      'Master cognitive/behavioral craving-interruption and high-risk situation plans.',
      'Engage consistent peer/family recovery support structures.',
    ],
    coreInterventions: [
      'Motivational enhancement, safety/withdrawal screening, and functional trigger mapping',
      'Structured CBT relapse prevention, emotion regulation, and lapse-recovery rehearsal',
      'Ongoing recovery network integration and maintenance tapering',
    ],
    dischargeCriteria: 'Sustained sobriety stability, active support engagement, and robust relapse plan.',
  },
  {
    code: 'F12.10',
    dsm5Label: 'Cannabis Use Disorder, mild',
    category: 'Substance-Related & Addictive',
    modality: 'Motivational Interviewing & CBT',
    measurementTool: 'CUDIT-R / Craving Log',
    defaultFrequency: 'Weekly (45 min)',
    coreGoals: [
      'Reduce or eliminate problematic cannabis use interfering with mood, sleep, or duty.',
      'Replace cannabis coping with adaptive stress and sleep regulation skills.',
      'Strengthen motivation and self-efficacy around sustained behavioral change.',
    ],
    coreInterventions: [
      'Functional analysis of cannabis use triggers and motivational enhancement',
      'CBT coping skills for anxiety, irritability, and sleep rebound',
      'Relapse prevention and long-term routine building',
    ],
    dischargeCriteria: 'Met use-reduction/abstinence goal with functional daytime/sleep stability.',
  },

  // Neurodevelopmental
  {
    code: 'F90.2',
    dsm5Label: 'Attention-Deficit/Hyperactivity Disorder (ADHD), combined presentation',
    category: 'Neurodevelopmental',
    modality: 'Adult ADHD CBT & Executive Function Coaching',
    measurementTool: 'ASRS-v1.1',
    defaultFrequency: 'Weekly (45 min)',
    coreGoals: [
      'Implement reliable external organization, calendar, and task-prioritization systems.',
      'Reduce impulsive decision-making and emotional dysregulation episodes.',
      'Improve occupational/academic task completion and time estimation accuracy.',
    ],
    coreInterventions: [
      'ADHD psychoeducation and daily planner/task-chunking system setup',
      'CBT for distractibility, procrastination, and adaptive self-instruction',
      'Environmental engineering, habit auditing, and maintenance review',
    ],
    dischargeCriteria: 'Consistent use of executive-function systems and improved ASRS functional rating.',
  },
  {
    code: 'F90.0',
    dsm5Label: 'Attention-Deficit/Hyperactivity Disorder (ADHD), predominantly inattentive',
    category: 'Neurodevelopmental',
    modality: 'Adult ADHD CBT & Executive Functioning Skills',
    measurementTool: 'ASRS-v1.1',
    defaultFrequency: 'Weekly (45 min)',
    coreGoals: [
      'Decrease task initiation barriers, forgetfulness, and sustained-attention lapses.',
      'Establish repeatable weekly planning and distraction-management workflows.',
      'Reframe internalized self-criticism related to executive dysfunction.',
    ],
    coreInterventions: [
      'Externalized task/reminder architecture and time-blocking protocols',
      'Cognitive restructuring of perfectionism/avoidance cycles',
      'Routine sustainability check-ins and relapse prevention',
    ],
    dischargeCriteria: 'Sustained improvement in task completion and reduced functional impairment.',
  },

  // Somatic, Personality & Clinical Focus (includes R45.82 from seeded referrals!)
  {
    code: 'R45.82',
    dsm5Label: 'Worries / Psychological Distress (Clinical Focus)',
    category: 'Somatic, Personality & Clinical Focus',
    modality: 'Brief CBT & Stress Management Counseling',
    measurementTool: 'GAD-7 / PHQ-9',
    defaultFrequency: 'Weekly (45 min)',
    coreGoals: [
      'Reduce persistent worry, mental tension, and emotional distress by >=40% on GAD-7.',
      'Develop practical cognitive reframing and physiological relaxation routines.',
      'Monitor for emerging mood or anxiety criteria and stabilize daily functioning.',
    ],
    coreInterventions: [
      'Baseline clinical assessment, worry-trigger logging, and relaxation coaching',
      'Cognitive restructuring of rumination and structured problem-solving',
      'Coping skill consolidation and maintenance/step-down planning',
    ],
    dischargeCriteria: 'GAD-7/PHQ-9 in minimal range with confident self-directed stress management.',
  },
  {
    code: 'F45.1',
    dsm5Label: 'Somatic Symptom Disorder',
    category: 'Somatic, Personality & Clinical Focus',
    modality: 'CBT for Somatic Distress & ACT',
    measurementTool: 'PHQ-15 / GAD-7',
    defaultFrequency: 'Weekly (45 min)',
    coreGoals: [
      'Reduce health-related anxiety, body hypervigilance, and symptom catastrophizing.',
      'Increase daily functional engagement despite physical discomfort.',
      'Coordinate unified care messaging with primary care provider.',
    ],
    coreInterventions: [
      'Biopsychosocial psychoeducation and somatic-stress cycle mapping',
      'Cognitive reframing of health threat appraisals and paced activity resumption',
      'ACT acceptance/values work and long-term self-management plan',
    ],
    dischargeCriteria: 'Reduced somatic distress/checking behaviors and restored daily activity levels.',
  },
  {
    code: 'F60.3',
    dsm5Label: 'Borderline Personality Disorder',
    category: 'Somatic, Personality & Clinical Focus',
    modality: 'Dialectical Behavior Therapy (DBT) Skills & Individual Therapy',
    measurementTool: 'DBT Diary Card / PHQ-9',
    defaultFrequency: 'Weekly (45–60 min)',
    coreGoals: [
      'Maintain safety with zero self-harm or crisis behaviors using distress-tolerance skills.',
      'Improve emotion regulation, mindfulness, and interpersonal effectiveness.',
      'Reduce crisis-driven relationship conflict and impulsive coping.',
    ],
    coreInterventions: [
      'DBT diary card monitoring, crisis survival (TIPP/ACCEPTS), and safety planning',
      'Core DBT modules: Mindfulness, Distress Tolerance, Emotion Regulation, Interpersonal Effectiveness',
      'Generalization of skills across high-stress triggers and maintenance planning',
    ],
    dischargeCriteria: 'Sustained behavioral safety, consistent diary-card skill use, and improved relational stability.',
  },
  {
    code: 'Z63.0',
    dsm5Label: 'Relationship Distress with Spouse or Intimate Partner',
    category: 'Somatic, Personality & Clinical Focus',
    modality: 'CBT Communication Skills & Emotionally Focused Framework',
    measurementTool: 'CSI-4 / Clinical Goal Scaling',
    defaultFrequency: 'Weekly (45 min)',
    coreGoals: [
      'Reduce conflict escalation cycles and improve assertive, non-defensive communication.',
      'Establish constructive boundary-setting and collaborative problem-solving routines.',
      'Strengthen emotional safety and mutual support within the relationship.',
    ],
    coreInterventions: [
      'Conflict-cycle mapping and de-escalation/time-out agreements',
      'Assertive communication, active listening, and cognitive reappraisal of partner intent',
      'Ongoing relational maintenance check-ins and relapse prevention',
    ],
    dischargeCriteria: 'Decreased conflict intensity/frequency and sustained constructive communication habits.',
  },
  {
    code: 'Z56.9',
    dsm5Label: 'Occupational / Military Transition Problem',
    category: 'Somatic, Personality & Clinical Focus',
    modality: 'Solution-Focused CBT & Career/Transition Coaching',
    measurementTool: 'GAD-7 / Goal Attainment Scaling',
    defaultFrequency: 'Weekly / Biweekly (45 min)',
    coreGoals: [
      'Clarify occupational/transition stressors and build structured action roadmap.',
      'Reduce work-related burnout, irritability, and transition uncertainty.',
      'Establish sustainable work-life boundaries and stress recovery habits.',
    ],
    coreInterventions: [
      'Values/strengths mapping and structured problem-solving around occupational barriers',
      'Cognitive restructuring for imposter syndrome, burnout, or transition grief',
      'Action-plan execution review and transition sustainability plan',
    ],
    dischargeCriteria: 'Reduced occupational distress and confident progress on transition goals.',
  },
];

export function normalizeDsm5Code(code: string): string {
  return (code || '').trim().toUpperCase();
}

export function findDsm5Entry(
  code: string,
  catalog: Dsm5CodeEntry[] = DEFAULT_DSM5_CATALOG
): Dsm5CodeEntry | undefined {
  const normalized = normalizeDsm5Code(code);
  if (!normalized) return undefined;
  return catalog.find((item) => item.code.toUpperCase() === normalized);
}

/**
 * Generates a clinically structured Basic Treatment Plan for a specific DSM-5 code,
 * dynamically scaled to the exact number of authorized appointments on the claim/authorization.
 */
export function generateBasicTreatmentPlan(opts: {
  slot: 'A' | 'B' | 'C' | 'D';
  code: string;
  authorizedAppointments: number;
  catalog?: Dsm5CodeEntry[];
}): ClaimTreatmentPlan {
  const normalizedCode = normalizeDsm5Code(opts.code);
  const visits = Math.max(1, Math.min(120, Math.round(Number(opts.authorizedAppointments) || 12)));
  const entry = findDsm5Entry(normalizedCode, opts.catalog || DEFAULT_DSM5_CATALOG);

  const label = entry?.dsm5Label || `DSM-5 / ICD-10 Behavioral Health Condition (${normalizedCode})`;
  const category = entry?.category || 'Clinical Behavioral Health';
  const modality = entry?.modality || 'Evidence-Based Cognitive Behavioral Therapy (CBT)';
  const measurementTool = entry?.measurementTool || 'PHQ-9 / GAD-7';
  const coreGoals = entry?.coreGoals || [
    `Reduce primary clinical distress and functional impairment associated with ${normalizedCode}.`,
    'Build measurable cognitive, behavioral, and emotional self-regulation strategies.',
    'Establish a sustainable relapse-prevention and maintenance routine prior to discharge.',
  ];
  const coreInterventions = entry?.coreInterventions || [
    'Diagnostic assessment, baseline symptom measurement, and collaborative goal setting',
    'Core evidence-based CBT skill training and structured behavioral homework',
    'Progress monitoring, relapse prevention, and discharge/transition planning',
  ];
  const dischargeCriteria =
    entry?.dischargeCriteria ||
    `Clinically meaningful symptom reduction on ${measurementTool} and independent mastery of coping/relapse-prevention plan.`;

  let frequency = entry?.defaultFrequency || 'Weekly (45 min)';
  let sessionPhases: TreatmentPlanPhase[] = [];

  if (visits === 1) {
    frequency = 'Single Consultation / Evaluation (45–60 min)';
    sessionPhases = [
      {
        sessionRange: 'Session 1',
        phaseTitle: 'Diagnostic Evaluation & Stabilization Brief',
        focus: `Complete intake assessment for ${label}, establish baseline ${measurementTool}, provide immediate coping psychoeducation, and determine follow-up authorization needs.`,
      },
    ];
  } else if (visits <= 3) {
    frequency = 'Weekly Brief Intervention (45 min)';
    sessionPhases = [
      {
        sessionRange: 'Session 1',
        phaseTitle: 'Intake, Baseline & Safety Stabilization',
        focus: `Diagnostic clarification (${normalizedCode}), baseline ${measurementTool} score, and immediate grounding/coping plan.`,
      },
      {
        sessionRange: visits === 2 ? 'Session 2' : `Sessions 2–${visits}`,
        phaseTitle: 'Targeted Brief Intervention & Disposition',
        focus: `${coreInterventions[1]}. Review ${measurementTool} progress, finalize self-management toolkit, and coordinate continuation auth if clinically warranted.`,
      },
    ];
  } else if (visits <= 8) {
    const activeEnd = visits - 1;
    frequency = 'Weekly (45 min) — Brief Focused Protocol';
    sessionPhases = [
      {
        sessionRange: 'Session 1',
        phaseTitle: 'Assessment, Baseline & Goal Alignment',
        focus: `Confirm ${label} criteria, administer baseline ${measurementTool}, and establish measurable brief-therapy objectives.`,
      },
      {
        sessionRange: `Sessions 2–${activeEnd}`,
        phaseTitle: 'Focused Active Skill Building',
        focus: `${coreInterventions[0]}; ${coreInterventions[1]}. Conduct midpoint ${measurementTool} check at Session ${Math.ceil(visits / 2)}.`,
      },
      {
        sessionRange: `Session ${visits}`,
        phaseTitle: 'Consolidation & Relapse Prevention',
        focus: `${coreInterventions[2]}. Re-administer ${measurementTool} to document outcome gains and finalize discharge/maintenance plan.`,
      },
    ];
  } else if (visits <= 16) {
    const phase1End = 2;
    const phase3Start = Math.max(phase1End + 2, visits - 2);
    const midSession = Math.round(visits / 2);
    frequency = 'Weekly (45–60 min) — Standard Evidence-Based Protocol';
    sessionPhases = [
      {
        sessionRange: `Sessions 1–${phase1End}`,
        phaseTitle: 'Intake, Stabilization & Treatment Mapping',
        focus: `Comprehensive biopsychosocial assessment for ${label}, baseline ${measurementTool}, safety/coping foundation, and shared session roadmap.`,
      },
      {
        sessionRange: `Sessions ${phase1End + 1}–${phase3Start - 1}`,
        phaseTitle: `Core ${modality.split('/')[0].trim()} Intervention`,
        focus: `${coreInterventions[1]}. Re-measure ${measurementTool} at Session ${midSession} to track symptom trajectory and calibrate interventions.`,
      },
      {
        sessionRange: `Sessions ${phase3Start}–${visits}`,
        phaseTitle: 'Skill Consolidation, Relapse Prevention & Discharge',
        focus: `${coreInterventions[2]}. Complete final ${measurementTool} outcome comparison, finalize relapse-prevention blueprint, and evaluate discharge or re-authorization criteria.`,
      },
    ];
  } else {
    const p1End = Math.min(3, Math.max(2, Math.round(visits * 0.12)));
    const p2End = Math.max(p1End + 3, Math.round(visits * 0.62));
    const p3End = Math.max(p2End + 2, Math.round(visits * 0.85));
    const reviewStep = Math.max(4, Math.round(visits / 4));
    frequency = 'Weekly tapering to Biweekly in maintenance phase (45–60 min)';
    sessionPhases = [
      {
        sessionRange: `Sessions 1–${p1End}`,
        phaseTitle: 'Assessment, Stabilization & Alliance Building',
        focus: `Full diagnostic formulation (${normalizedCode}), baseline ${measurementTool}, safety/stabilization routines, and multi-phase care targets.`,
      },
      {
        sessionRange: `Sessions ${p1End + 1}–${p2End}`,
        phaseTitle: 'Intensive Core Treatment Phase',
        focus: `Deliver structured ${modality}: ${coreInterventions[1]}. Administer ${measurementTool} every ${reviewStep} sessions to document medical necessity and measurable progress.`,
      },
      {
        sessionRange: `Sessions ${p2End + 1}–${p3End}`,
        phaseTitle: 'Generalization & Functional Recovery',
        focus: `Apply coping/cognitive mastery across real-world occupational, military, and family triggers. Address residual symptoms and review ${measurementTool} trends.`,
      },
      {
        sessionRange: `Sessions ${p3End + 1}–${visits}`,
        phaseTitle: 'Tapering, Relapse Prevention & Discharge Review',
        focus: `Taper session frequency to biweekly maintenance, rehearse written relapse-prevention plan (${coreInterventions[2]}), and finalize discharge or TriWest continuation justification.`,
      },
    ];
  }

  return {
    slot: opts.slot,
    dsm5Code: normalizedCode,
    dsm5Label: label,
    category,
    authorizedAppointments: visits,
    frequency,
    modality,
    measurementTool,
    primaryGoal: coreGoals[0],
    objectives: coreGoals.slice(0, 3),
    sessionPhases,
    dischargeCriteria,
  };
}

/**
 * Formats all DSM-5 treatment plans attached to a claim into a crisp, clinically accurate
 * summary suited for the official 6-line Tricare West Claim Superbill AcroForm field.
 */
export function formatTreatmentPlansForSuperbill(
  plans: ClaimTreatmentPlan[],
  cptCode = '90834'
): string {
  if (!plans.length) {
    return `Completed behavioral health session (${cptCode}). Reviewed symptoms, coping progress, and TriWest treatment plan objectives.`;
  }
  const visits = plans[0]?.authorizedAppointments || 12;
  const planSnippets = plans.map((p) => {
    const firstPhase = p.sessionPhases[0]?.sessionRange || 'S1';
    const lastPhase = p.sessionPhases[p.sessionPhases.length - 1]?.sessionRange || `S${p.authorizedAppointments}`;
    const shortModality = p.modality.split('&')[0].split('/')[0].trim();
    return `${p.dsm5Code} (${p.dsm5Label.split(',')[0]}): ${shortModality} [${p.authorizedAppointments} auth visits, ${firstPhase} to ${lastPhase}; track via ${p.measurementTool}] — Goal: ${p.primaryGoal.replace(/\.$/, '')}`;
  });
  return `Auth Plan (${visits} authorized visits, CPT ${cptCode}): ${planSnippets.join(' | ')}. Patient engaged well; continuing structured phase milestones per TriWest authorization.`;
}
