export interface FirstAidProtocol {
  id: 'choking' | 'burns' | 'fainting' | 'bleeding' | 'hypoglycemia';
  urgency: 'critical' | 'urgent';
  titleEn: string;
  titleAr: string;
  summaryEn: string;
  summaryAr: string;
  stepsEn: string[];
  stepsAr: string[];
  doNotEn: string[];
  doNotAr: string[];
  callEmergencyWhenEn: string;
  callEmergencyWhenAr: string;
}

export const FIRST_AID_PROTOCOLS: FirstAidProtocol[] = [
  {
    id: 'choking',
    urgency: 'critical',
    titleEn: 'Choking (Airway Obstruction)',
    titleAr: 'الاختناق (انسداد مجرى التنفس)',
    summaryEn: 'Immediate action when a person cannot breathe, cough, or speak.',
    summaryAr: 'تصرف فوري عندما يعجز المصاب عن التنفس أو السعال أو الكلام.',
    stepsEn: [
      'Ask: "Are you choking?" If they can cough forcefully, encourage them to keep coughing.',
      'If they cannot breathe or speak, call emergency services immediately.',
      'Stand behind the person, lean them forward, and deliver up to 5 firm back blows between the shoulder blades with the heel of your hand.',
      'If unsuccessful, perform up to 5 abdominal thrusts (Heimlich): place a fist just above the navel, grasp it with the other hand, and pull sharply inward and upward.',
      'Alternate 5 back blows and 5 abdominal thrusts until the object is expelled or the person becomes unresponsive (begin CPR if unresponsive).',
    ],
    stepsAr: [
      'اسأل المصاب: "هل تختنق؟". إذا كان يسعل بقوة شجعه على الاستمرار بالسعال.',
      'إذا لم يستطع التنفس أو الكلام، اطلب الإسعاف فوراً.',
      'قف خلف المصاب وأمله للأمام، ووجه 5 ضربات حازمة بكعب اليد بين لوحي الكتف.',
      'إذا لم يخرج الجسم، نفذ 5 ضغطات بطنية (مناورة هيمليك): ضع قبضة يدك فوق السرة مباشرة وامسكها باليد الأخرى واضغط للداخل وللأعلى بسرعة.',
      'ناوب بين 5 ضربات على الظهر و5 ضغطات بطنية حتى يخرج الجسم الغريب، وابدأ الإنعاش القلبي إذا فقد الوعي.',
    ],
    doNotEn: [
      'Do not perform blind finger sweeps inside the mouth.',
      'Do not give water or food while the airway is blocked.',
      'For pregnant or obese individuals, use chest thrusts instead of abdominal thrusts.',
    ],
    doNotAr: [
      'لا تدخل أصابعك بشكل عشوائي داخل الفم دون رؤية الجسم الغريب.',
      'لا تعطِ المصاب ماءً أو طعاماً أثناء الاختناق.',
      'للحوامل أو أصحاب السمنة، اضغط على منتصف الصدر بدلاً من البطن.',
    ],
    callEmergencyWhenEn: 'Immediately if unable to speak, breathe, or turning bluish.',
    callEmergencyWhenAr: 'فوراً عند العجز عن التنفس أو الكلام أو تغير لون الشفاه للأزرق.',
  },
  {
    id: 'burns',
    urgency: 'urgent',
    titleEn: 'Burns (Thermal & Scald)',
    titleAr: 'الحروق (الحرارية والسوائل الساخنة)',
    summaryEn: 'Rapid cooling protects deeper tissue and reduces scarring.',
    summaryAr: 'التبريد السريع بالماء يحمي الأنسجة العميقة ويقلل المضاعفات.',
    stepsEn: [
      'Move the person away from the heat source safely.',
      'Cool the burn immediately under cool (not ice-cold) running tap water for 15 to 20 minutes.',
      'Gently remove rings, watches, or tight clothing near the area before swelling starts—unless stuck to the skin.',
      'Cover the cooled burn loosely with sterile non-stick gauze or clean plastic wrap.',
      'Offer standard pain relief if appropriate and seek medical care for deep, facial, hand, joint, or large burns.',
    ],
    stepsAr: [
      'أبعد المصاب عن مصدر الحرارة بأمان.',
      'برّد مكان الحرق فوراً تحت ماء جاري معتدل البرودة (غير مثلج) لمدة 15 إلى 20 دقيقة.',
      'انزع الخواتم والساعات والملابس غير الملتصقة قبل حدوث التورم.',
      'غطِّ الحرق بلطف بشاش معقم غير لاصق أو غلاف نظيف.',
      'راجع الطوارئ فوراً إذا كان الحرق عميقاً أو في الوجه أو اليدين أو المفاصل أو بمساحة كبيرة.',
    ],
    doNotEn: [
      'Do not apply ice, butter, toothpaste, coffee, or oils.',
      'Do not pop blisters—they protect against infection.',
      'Do not peel away fabric fused to burned skin.',
    ],
    doNotAr: [
      'لا تضع الثلج أو معجون الأسنان أو الزبدة أو القهوة أو الزيوت.',
      'لا تفقأ الفقاعات الجلدية لأنها تحمي من العدوى.',
      'لا تنزع الملابس الملتصقة بالجلد المحترق.',
    ],
    callEmergencyWhenEn: 'For electrical/chemical burns, airway/facial burns, or burns larger than the palm.',
    callEmergencyWhenAr: 'في الحروق الكهربائية أو الكيميائية أو حروق الوجه ومجرى التنفس أو الحروق الواسعة.',
  },
  {
    id: 'fainting',
    urgency: 'urgent',
    titleEn: 'Fainting (Syncope)',
    titleAr: 'الإغماء (فقدان الوعي المؤقت)',
    summaryEn: 'Restore blood flow to the brain and check breathing safely.',
    summaryAr: 'إعادة تدفق الدم للدماغ والتأكد من التنفس بأمان.',
    stepsEn: [
      'Lay the person flat on their back in a safe, ventilated area.',
      'Check responsiveness and normal breathing. If not breathing, call emergency services and start CPR.',
      'If breathing normally, elevate their legs about 30 cm (12 inches) to restore blood flow to the brain.',
      'Loosen tight collars, belts, or scarves.',
      'Keep them lying down for 5–10 minutes after waking and offer sips of water once fully alert.',
    ],
    stepsAr: [
      'مدّد المصاب على ظهره في مكان آمن وجيد التهوية.',
      'تحقق من الوعي والتنفس الطبيعي. إذا لم يكن يتنفس اطلب الإسعاف وابدأ الإنعاش.',
      'إذا كان يتنفس طبيعياً، ارفع ساقيه بنحو 30 سم لتسهيل وصول الدم للدماغ.',
      'فك الأزرار والأحزمة والأوشحة الضيقة حول الرقبة.',
      'اتركه مستلقياً 5–10 دقائق بعد الإفاقة ثم أعطه رشفات ماء عند استعادة الوعي الكامل.',
    ],
    doNotEn: [
      'Do not sit or stand the person up immediately.',
      'Do not pour water on the face or give liquids while drowsy.',
      'If pregnant, tilt gently onto the left side rather than flat on the back.',
    ],
    doNotAr: [
      'لا تجلس المصاب أو توقفه فوراً بعد الإفاقة.',
      'لا ترش الماء على الوجه ولا تعطِ سوائل قبل استعادة الوعي التام.',
      'للحامل، ضعها على جانبها الأيسر بدلاً من الاستلقاء المسطح على الظهر.',
    ],
    callEmergencyWhenEn: 'If unconscious > 1 minute, chest pain, head injury, seizures, or pregnancy.',
    callEmergencyWhenAr: 'إذا استمر الإغماء أكثر من دقيقة، أو رافقه ألم صدر أو إصابة رأس أو تشنجات.',
  },
  {
    id: 'bleeding',
    urgency: 'critical',
    titleEn: 'Severe Bleeding',
    titleAr: 'النزيف الشديد',
    summaryEn: 'Direct firm pressure is the fastest way to stop life-threatening blood loss.',
    summaryAr: 'الضغط المباشر والمستمر هو أسرع وسيلة لوقف النزيف الخطير.',
    stepsEn: [
      'Call emergency services right away for heavy or spurting bleeding.',
      'Apply firm, direct, continuous pressure over the wound using sterile gauze or the cleanest cloth available.',
      'If blood soaks through, do NOT remove the first pad—place another pad directly on top and keep pressing.',
      'Have the person lie flat and keep them warm to prevent shock.',
      'If an embedded object is in the wound, press around its edges rather than pulling it out.',
    ],
    stepsAr: [
      'اطلب الإسعاف فوراً في حالات النزيف الغزير أو المتدفق.',
      'اضغط بقوة وبشكل مباشر ومستمر على الجرح باستخدام شاش معقم أو أنظف قماش متوفر.',
      'إذا تشرب الشاش بالدم لا تنزعه، بل ضع طبقة جديدة فوقه واستمر بالضغط.',
      'مدّد المصاب وغطّه للحفاظ على حرارة جسمه ومنع الصدمة.',
      'إذا كان هناك جسم مغروس في الجرح، لا تسحبه بل اضغط حوله.',
    ],
    doNotEn: [
      'Do not remove embedded objects.',
      'Do not lift dressings repeatedly to check if bleeding stopped.',
      'Do not apply a tourniquet unless trained and direct pressure fails on a limb.',
    ],
    doNotAr: [
      'لا تنزع أي جسم مغروس داخل الجرح.',
      'لا ترفع الضمادة كل لحظة لفحص الجرح حتى لا يتجدد النزيف.',
      'لا تستخدم عاصبة إلا عند فشل الضغط المباشر في نزيف طرف يهدد الحياة وبمعرفة صحيحة.',
    ],
    callEmergencyWhenEn: 'Immediately if blood soaks through dressings, spurts, or person feels dizzy/pale.',
    callEmergencyWhenAr: 'فوراً عند استمرار النزيف أو شحوب الوجه أو الدوار أو تسارع النبض.',
  },
  {
    id: 'hypoglycemia',
    urgency: 'critical',
    titleEn: 'Low Blood Sugar (Hypoglycemia)',
    titleAr: 'هبوط السكر الحاد',
    summaryEn: 'Fast-acting sugar restores brain glucose rapidly when the patient is awake.',
    summaryAr: 'السكريات سريعة الامتصاص ترفع السكر فوراً بشرط أن يكون المريض واعياً.',
    stepsEn: [
      'Confirm symptoms (shaking, sweating, confusion, dizziness, hunger) or check glucometer (< 70 mg/dL).',
      'If AWAKE and able to swallow safely, give 15 grams of fast-acting sugar: half cup juice/regular soda, 1 tablespoon honey/sugar, or 3–4 glucose tablets.',
      'Wait 15 minutes and re-check blood sugar. Repeat 15g sugar if still below 70 mg/dL.',
      'Once normalized, provide a small balanced snack (crackers, bread, cheese) if the next meal is > 1 hour away.',
      'If UNCONSCIOUS or unable to swallow, place in recovery position and call emergency services immediately (use glucagon if prescribed).',
    ],
    stepsAr: [
      'تحقق من الأعراض (رجفة، تعرق بارد، دوخة، تشوش، جوع شديد) أو قِس السكر (أقل من 70 ملغ/ديسيلتر).',
      'إذا كان المريض واعياً وقادراً على البلع، أعطه 15 غراماً من السكر السريع: نصف كوب عصير أو ملعقة كبيرة عسل أو 3–4 حبات تمر أو سكر.',
      'انتظر 15 دقيقة وأعد الفحص؛ كرر الجرعة إذا بقي السكر أقل من 70.',
      'بعد التحسن، قدّم وجبة خفيفة تحتوي كربوهيدرات معقدة وبروتين إذا كانت الوجبة القادمة بعيدة.',
      'إذا كان فاقداً للوعي لا تعطه أي شيء بالفم، ضعه بوضعية الإفاقة واطلب الإسعاف فوراً (أو استخدم إبرة الجلوكاجون إن توفرت).',
    ],
    doNotEn: [
      'NEVER put food, honey, or liquids into the mouth of an unconscious or seizing person.',
      'Do not use chocolate or diet soda for initial rescue (fat slows sugar absorption; diet has no sugar).',
      'Do not give insulin during hypoglycemia.',
    ],
    doNotAr: [
      'ممنوع نهائياً وضع أي طعام أو سوائل في فم مريض فاقد للوعي.',
      'لا تستخدم الشوكولاتة أو المشروبات الدايت للإسعاف السريع.',
      'لا تعطِ الأنسولين أبداً أثناء هبوط السكر.',
    ],
    callEmergencyWhenEn: 'Immediately if unresponsive, confused, seizing, or unable to swallow.',
    callEmergencyWhenAr: 'فوراً عند فقدان الوعي أو التشنج أو العجز عن البلع.',
  },
];
