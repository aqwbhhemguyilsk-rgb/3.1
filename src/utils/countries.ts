export interface CountryItem {
  code: string;      // ISO код ('UA', 'PL', 'DE', 'KZ', 'RU', 'US', 'BY', 'UZ', 'GB', ...)
  name: string;      // Название на русском
  dialCode: string;  // Телефонный код ('+380', '+48', '+49', '+7', '+1', ...)
  flag: string;      // Эмодзи флага
  mask: string;      // Маска форматирования ('XX XXX XX XX', 'XXX XXX XXX', 'XXX XXX-XX-XX')
  searchAliases?: string; // Латинские / альтернативные названия для быстрого поиска
}

export const COUNTRIES_LIST: CountryItem[] = [
  // Популярные страны вверху списка (индексы 0..3 используются в detectDefaultCountry)
  { code: 'UA', name: 'Украина', dialCode: '+380', flag: '🇺🇦', mask: 'XX XXX XX XX', searchAliases: 'ukraine ukraina' },
  { code: 'PL', name: 'Польша', dialCode: '+48', flag: '🇵🇱', mask: 'XXX XXX XXX', searchAliases: 'poland polska' },
  { code: 'DE', name: 'Германия', dialCode: '+49', flag: '🇩🇪', mask: 'XXXX XXXXXXX', searchAliases: 'germany deutschland' },
  { code: 'KZ', name: 'Казахстан', dialCode: '+7', flag: '🇰🇿', mask: 'XXX XXX XX XX', searchAliases: 'kazakhstan qazaqstan' },
  { code: 'RU', name: 'Россия', dialCode: '+7', flag: '🇷🇺', mask: 'XXX XXX-XX-XX', searchAliases: 'russia rossiya' },
  { code: 'BY', name: 'Беларусь', dialCode: '+375', flag: '🇧🇾', mask: 'XX XXX-XX-XX', searchAliases: 'belarus' },
  { code: 'UZ', name: 'Узбекистан', dialCode: '+998', flag: '🇺🇿', mask: 'XX XXX XX XX', searchAliases: 'uzbekistan' },
  { code: 'US', name: 'США', dialCode: '+1', flag: '🇺🇸', mask: '(XXX) XXX-XXXX', searchAliases: 'usa united states america' },
  { code: 'GB', name: 'Великобритания', dialCode: '+44', flag: '🇬🇧', mask: 'XXXX XXXXXX', searchAliases: 'uk united kingdom britain england' },

  // Полный алфавитный список остальных стран и территорий мира
  { code: 'AU', name: 'Австралия', dialCode: '+61', flag: '🇦🇺', mask: 'XXX XXX XXX', searchAliases: 'australia' },
  { code: 'AT', name: 'Австрия', dialCode: '+43', flag: '🇦🇹', mask: 'XXX XXXXXXX', searchAliases: 'austria osterreich' },
  { code: 'AZ', name: 'Азербайджан', dialCode: '+994', flag: '🇦🇿', mask: 'XX XXX XX XX', searchAliases: 'azerbaijan' },
  { code: 'AL', name: 'Албания', dialCode: '+355', flag: '🇦🇱', mask: 'XX XXX XXXX', searchAliases: 'albania shqiperia' },
  { code: 'DZ', name: 'Алжир', dialCode: '+213', flag: '🇩🇿', mask: 'XXX XX XX XX', searchAliases: 'algeria' },
  { code: 'AS', name: 'Американское Самоа', dialCode: '+1684', flag: '🇦🇸', mask: 'XXX XXXX', searchAliases: 'american samoa' },
  { code: 'AI', name: 'Ангилья', dialCode: '+1264', flag: '🇦🇮', mask: 'XXX XXXX', searchAliases: 'anguilla' },
  { code: 'AO', name: 'Ангола', dialCode: '+244', flag: '🇦🇴', mask: 'XXX XXX XXX', searchAliases: 'angola' },
  { code: 'AD', name: 'Андорра', dialCode: '+376', flag: '🇦🇩', mask: 'XXX XXX', searchAliases: 'andorra' },
  { code: 'AG', name: 'Антигуа и Барбуда', dialCode: '+1268', flag: '🇦🇬', mask: 'XXX XXXX', searchAliases: 'antigua barbuda' },
  { code: 'AR', name: 'Аргентина', dialCode: '+54', flag: '🇦🇷', mask: 'XX XXXX XXXX', searchAliases: 'argentina' },
  { code: 'AM', name: 'Армения', dialCode: '+374', flag: '🇦🇲', mask: 'XX XXX XXX', searchAliases: 'armenia hayastan' },
  { code: 'AW', name: 'Аруба', dialCode: '+297', flag: '🇦🇼', mask: 'XXX XXXX', searchAliases: 'aruba' },
  { code: 'AF', name: 'Афганистан', dialCode: '+93', flag: '🇦🇫', mask: 'XX XXX XXXX', searchAliases: 'afghanistan' },
  { code: 'BS', name: 'Багамы', dialCode: '+1242', flag: '🇧🇸', mask: 'XXX XXXX', searchAliases: 'bahamas' },
  { code: 'BD', name: 'Бангладеш', dialCode: '+880', flag: '🇧🇩', mask: 'XXXX XXXXXX', searchAliases: 'bangladesh' },
  { code: 'BB', name: 'Барбадос', dialCode: '+1246', flag: '🇧🇧', mask: 'XXX XXXX', searchAliases: 'barbados' },
  { code: 'BH', name: 'Бахрейн', dialCode: '+973', flag: '🇧🇭', mask: 'XXXX XXXX', searchAliases: 'bahrain' },
  { code: 'BZ', name: 'Белиз', dialCode: '+501', flag: '🇧🇿', mask: 'XXX XXXX', searchAliases: 'belize' },
  { code: 'BE', name: 'Бельгия', dialCode: '+32', flag: '🇧🇪', mask: 'XXX XX XX XX', searchAliases: 'belgium belgique' },
  { code: 'BJ', name: 'Бенин', dialCode: '+229', flag: '🇧🇯', mask: 'XX XX XX XX', searchAliases: 'benin' },
  { code: 'BM', name: 'Бермуды', dialCode: '+1441', flag: '🇧🇲', mask: 'XXX XXXX', searchAliases: 'bermuda' },
  { code: 'BG', name: 'Болгария', dialCode: '+359', flag: '🇧🇬', mask: 'XX XXX XXXX', searchAliases: 'bulgaria' },
  { code: 'BO', name: 'Боливия', dialCode: '+591', flag: '🇧🇴', mask: 'X XXX XXXX', searchAliases: 'bolivia' },
  { code: 'BA', name: 'Босния и Герцеговина', dialCode: '+387', flag: '🇧🇦', mask: 'XX XXX XXX', searchAliases: 'bosnia herzegovina' },
  { code: 'BW', name: 'Ботсвана', dialCode: '+267', flag: '🇧🇼', mask: 'XX XXX XXX', searchAliases: 'botswana' },
  { code: 'BR', name: 'Бразилия', dialCode: '+55', flag: '🇧🇷', mask: '(XX) XXXXX-XXXX', searchAliases: 'brazil brasil' },
  { code: 'BN', name: 'Бруней', dialCode: '+673', flag: '🇧🇳', mask: 'XXX XXXX', searchAliases: 'brunei' },
  { code: 'BF', name: 'Буркина-Фасо', dialCode: '+226', flag: '🇧🇫', mask: 'XX XX XX XX', searchAliases: 'burkina faso' },
  { code: 'BI', name: 'Бурунди', dialCode: '+257', flag: '🇧🇮', mask: 'XX XX XX XX', searchAliases: 'burundi' },
  { code: 'BT', name: 'Бутан', dialCode: '+975', flag: '🇧🇹', mask: 'XX XXX XXX', searchAliases: 'bhutan' },
  { code: 'VU', name: 'Вануату', dialCode: '+678', flag: '🇻🇺', mask: 'XXX XXXX', searchAliases: 'vanuatu' },
  { code: 'VA', name: 'Ватикан', dialCode: '+379', flag: '🇻🇦', mask: 'XX XXXX XXXX', searchAliases: 'vatican' },
  { code: 'HU', name: 'Венгрия', dialCode: '+36', flag: '🇭🇺', mask: 'XX XXX XXXX', searchAliases: 'hungary magyar' },
  { code: 'VE', name: 'Венесуэла', dialCode: '+58', flag: '🇻🇪', mask: 'XXX XXX XXXX', searchAliases: 'venezuela' },
  { code: 'VG', name: 'Виргинские о-ва (Брит.)', dialCode: '+1284', flag: '🇻🇬', mask: 'XXX XXXX', searchAliases: 'british virgin islands' },
  { code: 'VI', name: 'Виргинские о-ва (США)', dialCode: '+1340', flag: '🇻🇮', mask: 'XXX XXXX', searchAliases: 'us virgin islands' },
  { code: 'TL', name: 'Восточный Тимор', dialCode: '+670', flag: '🇹🇱', mask: 'XXXX XXXX', searchAliases: 'timor leste east timor' },
  { code: 'VN', name: 'Вьетнам', dialCode: '+84', flag: '🇻🇳', mask: 'XXX XXX XXXX', searchAliases: 'vietnam' },
  { code: 'GA', name: 'Габон', dialCode: '+241', flag: '🇬🇦', mask: 'X XX XX XX', searchAliases: 'gabon' },
  { code: 'HT', name: 'Гаити', dialCode: '+509', flag: '🇭🇹', mask: 'XX XX XXXX', searchAliases: 'haiti' },
  { code: 'GY', name: 'Гайана', dialCode: '+592', flag: '🇬🇾', mask: 'XXX XXXX', searchAliases: 'guyana' },
  { code: 'GM', name: 'Гамбия', dialCode: '+220', flag: '🇬🇲', mask: 'XXX XXXX', searchAliases: 'gambia' },
  { code: 'GH', name: 'Гана', dialCode: '+233', flag: '🇬🇭', mask: 'XX XXX XXXX', searchAliases: 'ghana' },
  { code: 'GP', name: 'Гваделупа', dialCode: '+590', flag: '🇬🇵', mask: 'XXX XX XX XX', searchAliases: 'guadeloupe' },
  { code: 'GT', name: 'Гватемала', dialCode: '+502', flag: '🇬🇹', mask: 'XXXX XXXX', searchAliases: 'guatemala' },
  { code: 'GN', name: 'Гвинея', dialCode: '+224', flag: '🇬🇳', mask: 'XXX XX XX XX', searchAliases: 'guinea' },
  { code: 'GW', name: 'Гвинея-Бисау', dialCode: '+245', flag: '🇬🇼', mask: 'XXX XXXX', searchAliases: 'guinea bissau' },
  { code: 'GI', name: 'Гибралтар', dialCode: '+350', flag: '🇬🇮', mask: 'XXXX XXXX', searchAliases: 'gibraltar' },
  { code: 'HN', name: 'Гондурас', dialCode: '+504', flag: '🇭🇳', mask: 'XXXX XXXX', searchAliases: 'honduras' },
  { code: 'HK', name: 'Гонконг', dialCode: '+852', flag: '🇭🇰', mask: 'XXXX XXXX', searchAliases: 'hong kong' },
  { code: 'GD', name: 'Гренада', dialCode: '+1473', flag: '🇬🇩', mask: 'XXX XXXX', searchAliases: 'grenada' },
  { code: 'GL', name: 'Гренландия', dialCode: '+299', flag: '🇬🇱', mask: 'XX XX XX', searchAliases: 'greenland' },
  { code: 'GR', name: 'Греция', dialCode: '+30', flag: '🇬🇷', mask: 'XXX XXX XXXX', searchAliases: 'greece hellas' },
  { code: 'GE', name: 'Грузия', dialCode: '+995', flag: '🇬🇪', mask: 'XXX XX XX XX', searchAliases: 'georgia sakartvelo' },
  { code: 'GU', name: 'Гуам', dialCode: '+1671', flag: '🇬🇺', mask: 'XXX XXXX', searchAliases: 'guam' },
  { code: 'DK', name: 'Дания', dialCode: '+45', flag: '🇩🇰', mask: 'XX XX XX XX', searchAliases: 'denmark danmark' },
  { code: 'CD', name: 'ДР Конго', dialCode: '+243', flag: '🇨🇩', mask: 'XX XXX XXXX', searchAliases: 'congo drc democratic republic' },
  { code: 'DJ', name: 'Джибути', dialCode: '+253', flag: '🇩🇯', mask: 'XX XX XX XX', searchAliases: 'djibouti' },
  { code: 'DM', name: 'Доминика', dialCode: '+1767', flag: '🇩🇲', mask: 'XXX XXXX', searchAliases: 'dominica' },
  { code: 'DO', name: 'Доминиканская Республика', dialCode: '+1809', flag: '🇩🇴', mask: 'XXX XXXX', searchAliases: 'dominican republic' },
  { code: 'EG', name: 'Египет', dialCode: '+20', flag: '🇪🇬', mask: 'XXX XXX XXXX', searchAliases: 'egypt' },
  { code: 'ZM', name: 'Замбия', dialCode: '+260', flag: '🇿🇲', mask: 'XX XXX XXXX', searchAliases: 'zambia' },
  { code: 'ZW', name: 'Зимбабве', dialCode: '+263', flag: '🇿🇼', mask: 'XX XXX XXXX', searchAliases: 'zimbabwe' },
  { code: 'IL', name: 'Израиль', dialCode: '+972', flag: '🇮🇱', mask: 'XX-XXX-XXXX', searchAliases: 'israel' },
  { code: 'IN', name: 'Индия', dialCode: '+91', flag: '🇮🇳', mask: 'XXXXX XXXXX', searchAliases: 'india' },
  { code: 'ID', name: 'Индонезия', dialCode: '+62', flag: '🇮🇩', mask: 'XXX XXXX XXXX', searchAliases: 'indonesia bali' },
  { code: 'JO', name: 'Иордания', dialCode: '+962', flag: '🇯🇴', mask: 'X XXXX XXXX', searchAliases: 'jordan' },
  { code: 'IQ', name: 'Ирак', dialCode: '+964', flag: '🇮🇶', mask: 'XXX XXX XXXX', searchAliases: 'iraq' },
  { code: 'IR', name: 'Иран', dialCode: '+98', flag: '🇮🇷', mask: 'XXX XXX XXXX', searchAliases: 'iran persia' },
  { code: 'IE', name: 'Ирландия', dialCode: '+353', flag: '🇮🇪', mask: 'XX XXX XXXX', searchAliases: 'ireland eire' },
  { code: 'IS', name: 'Исландия', dialCode: '+354', flag: '🇮🇸', mask: 'XXX XXXX', searchAliases: 'iceland island' },
  { code: 'ES', name: 'Испания', dialCode: '+34', flag: '🇪🇸', mask: 'XXX XX XX XX', searchAliases: 'spain espana' },
  { code: 'IT', name: 'Италия', dialCode: '+39', flag: '🇮🇹', mask: 'XXX XXX XXXX', searchAliases: 'italy italia' },
  { code: 'YE', name: 'Йемен', dialCode: '+967', flag: '🇾🇪', mask: 'XXX XXX XXX', searchAliases: 'yemen' },
  { code: 'CV', name: 'Кабо-Верде', dialCode: '+238', flag: '🇨🇻', mask: 'XXX XX XX', searchAliases: 'cabo verde cape verde' },
  { code: 'KH', name: 'Камбоджа', dialCode: '+855', flag: '🇰🇭', mask: 'XX XXX XXX', searchAliases: 'cambodia' },
  { code: 'CM', name: 'Камерун', dialCode: '+237', flag: '🇨🇲', mask: 'XXXX XXXX', searchAliases: 'cameroon' },
  { code: 'CA', name: 'Канада', dialCode: '+1', flag: '🇨🇦', mask: '(XXX) XXX-XXXX', searchAliases: 'canada' },
  { code: 'QA', name: 'Катар', dialCode: '+974', flag: '🇶🇦', mask: 'XXXX XXXX', searchAliases: 'qatar' },
  { code: 'KE', name: 'Кения', dialCode: '+254', flag: '🇰🇪', mask: 'XXX XXXXXX', searchAliases: 'kenya' },
  { code: 'CY', name: 'Кипр', dialCode: '+357', flag: '🇨🇾', mask: 'XX XXX XXX', searchAliases: 'cyprus' },
  { code: 'KI', name: 'Кирибати', dialCode: '+686', flag: '🇰🇮', mask: 'XXXX XXXX', searchAliases: 'kiribati' },
  { code: 'CN', name: 'Китай', dialCode: '+86', flag: '🇨🇳', mask: 'XXX XXXX XXXX', searchAliases: 'china' },
  { code: 'CO', name: 'Колумбия', dialCode: '+57', flag: '🇨🇴', mask: 'XXX XXX XXXX', searchAliases: 'colombia' },
  { code: 'KM', name: 'Коморы', dialCode: '+269', flag: '🇰🇲', mask: 'XXX XX XX', searchAliases: 'comoros' },
  { code: 'CG', name: 'Конго', dialCode: '+242', flag: '🇨🇬', mask: 'XX XXX XXXX', searchAliases: 'congo republic' },
  { code: 'XK', name: 'Косово', dialCode: '+383', flag: '🇽🇰', mask: 'XX XXX XXX', searchAliases: 'kosovo' },
  { code: 'CR', name: 'Коста-Рика', dialCode: '+506', flag: '🇨🇷', mask: 'XXXX XXXX', searchAliases: 'costa rica' },
  { code: 'CI', name: 'Кот-д’Ивуар', dialCode: '+225', flag: '🇨🇮', mask: 'XX XX XX XX XX', searchAliases: 'cote divoire ivory coast' },
  { code: 'CU', name: 'Куба', dialCode: '+53', flag: '🇨🇺', mask: 'X XXX XXXX', searchAliases: 'cuba' },
  { code: 'KW', name: 'Кувейт', dialCode: '+965', flag: '🇰🇼', mask: 'XXXX XXXX', searchAliases: 'kuwait' },
  { code: 'KG', name: 'Кыргызстан', dialCode: '+996', flag: '🇰🇬', mask: 'XXX XXX XXX', searchAliases: 'kyrgyzstan kirgizia' },
  { code: 'LA', name: 'Лаос', dialCode: '+856', flag: '🇱🇦', mask: 'XX XX XXX XXX', searchAliases: 'laos' },
  { code: 'LV', name: 'Латвия', dialCode: '+371', flag: '🇱🇻', mask: 'XX XXX XXX', searchAliases: 'latvia latvija' },
  { code: 'LS', name: 'Лесото', dialCode: '+266', flag: '🇱🇸', mask: 'XXXX XXXX', searchAliases: 'lesotho' },
  { code: 'LR', name: 'Либерия', dialCode: '+231', flag: '🇱🇷', mask: 'XX XXX XXXX', searchAliases: 'liberia' },
  { code: 'LB', name: 'Ливан', dialCode: '+961', flag: '🇱🇧', mask: 'XX XXX XXX', searchAliases: 'lebanon' },
  { code: 'LY', name: 'Ливия', dialCode: '+218', flag: '🇱🇾', mask: 'XX XXX XXXX', searchAliases: 'libya' },
  { code: 'LT', name: 'Литва', dialCode: '+370', flag: '🇱🇹', mask: 'XXX XXXXX', searchAliases: 'lithuania lietuva' },
  { code: 'LI', name: 'Лихтенштейн', dialCode: '+423', flag: '🇱🇮', mask: 'XXX XXXX', searchAliases: 'liechtenstein' },
  { code: 'LU', name: 'Люксембург', dialCode: '+352', flag: '🇱🇺', mask: 'XXX XXX XXX', searchAliases: 'luxembourg' },
  { code: 'MU', name: 'Маврикий', dialCode: '+230', flag: '🇲🇺', mask: 'XXXX XXXX', searchAliases: 'mauritius' },
  { code: 'MR', name: 'Мавритания', dialCode: '+222', flag: '🇲🇷', mask: 'XX XX XX XX', searchAliases: 'mauritania' },
  { code: 'MG', name: 'Мадагаскар', dialCode: '+261', flag: '🇲🇬', mask: 'XX XX XXX XX', searchAliases: 'madagascar' },
  { code: 'MO', name: 'Макао', dialCode: '+853', flag: '🇲🇴', mask: 'XXXX XXXX', searchAliases: 'macau macao' },
  { code: 'MW', name: 'Малави', dialCode: '+265', flag: '🇲🇼', mask: 'XXX XX XX XX', searchAliases: 'malawi' },
  { code: 'MY', name: 'Малайзия', dialCode: '+60', flag: '🇲🇾', mask: 'XX XXXX XXXX', searchAliases: 'malaysia' },
  { code: 'ML', name: 'Мали', dialCode: '+223', flag: '🇲🇱', mask: 'XX XX XX XX', searchAliases: 'mali' },
  { code: 'MV', name: 'Мальдивы', dialCode: '+960', flag: '🇲🇻', mask: 'XXX XXXX', searchAliases: 'maldives' },
  { code: 'MT', name: 'Мальта', dialCode: '+356', flag: '🇲🇹', mask: 'XXXX XXXX', searchAliases: 'malta' },
  { code: 'MA', name: 'Марокко', dialCode: '+212', flag: '🇲🇦', mask: 'XX XXXX XXX', searchAliases: 'morocco maroc' },
  { code: 'MQ', name: 'Мартиника', dialCode: '+596', flag: '🇲🇶', mask: 'XXX XX XX XX', searchAliases: 'martinique' },
  { code: 'MH', name: 'Маршалловы Острова', dialCode: '+692', flag: '🇲🇭', mask: 'XXX XXXX', searchAliases: 'marshall islands' },
  { code: 'MX', name: 'Мексика', dialCode: '+52', flag: '🇲🇽', mask: 'XX XXXX XXXX', searchAliases: 'mexico' },
  { code: 'MZ', name: 'Мозамбик', dialCode: '+258', flag: '🇲🇿', mask: 'XX XXX XXXX', searchAliases: 'mozambique' },
  { code: 'MD', name: 'Молдова', dialCode: '+373', flag: '🇲🇩', mask: 'XX XXX XXX', searchAliases: 'moldova' },
  { code: 'MC', name: 'Монако', dialCode: '+377', flag: '🇲🇨', mask: 'XX XX XX XX', searchAliases: 'monaco' },
  { code: 'MN', name: 'Монголия', dialCode: '+976', flag: '🇲🇳', mask: 'XXXX XXXX', searchAliases: 'mongolia' },
  { code: 'MS', name: 'Монтсеррат', dialCode: '+1664', flag: '🇲🇸', mask: 'XXX XXXX', searchAliases: 'montserrat' },
  { code: 'MM', name: 'Мьянма', dialCode: '+95', flag: '🇲🇲', mask: 'X XXX XXXX', searchAliases: 'myanmar burma' },
  { code: 'NA', name: 'Намибия', dialCode: '+264', flag: '🇳🇦', mask: 'XX XXX XXXX', searchAliases: 'namibia' },
  { code: 'NR', name: 'Науру', dialCode: '+674', flag: '🇳🇷', mask: 'XXX XXXX', searchAliases: 'nauru' },
  { code: 'NP', name: 'Непал', dialCode: '+977', flag: '🇳🇵', mask: 'XXX XXX XXXX', searchAliases: 'nepal' },
  { code: 'NE', name: 'Нигер', dialCode: '+227', flag: '🇳🇪', mask: 'XX XX XX XX', searchAliases: 'niger' },
  { code: 'NG', name: 'Нигерия', dialCode: '+234', flag: '🇳🇬', mask: 'XXX XXX XXXX', searchAliases: 'nigeria' },
  { code: 'NL', name: 'Нидерланды', dialCode: '+31', flag: '🇳🇱', mask: 'X XX XX XX XX', searchAliases: 'netherlands holland' },
  { code: 'NI', name: 'Никарагуа', dialCode: '+505', flag: '🇳🇮', mask: 'XXXX XXXX', searchAliases: 'nicaragua' },
  { code: 'NZ', name: 'Новая Зеландия', dialCode: '+64', flag: '🇳🇿', mask: 'XX XXX XXXX', searchAliases: 'new zealand' },
  { code: 'NC', name: 'Новая Каледония', dialCode: '+687', flag: '🇳🇨', mask: 'XX XX XX', searchAliases: 'new caledonia' },
  { code: 'NO', name: 'Норвегия', dialCode: '+47', flag: '🇳🇴', mask: 'XXX XX XXX', searchAliases: 'norway norge' },
  { code: 'AE', name: 'ОАЭ', dialCode: '+971', flag: '🇦🇪', mask: 'XX XXX XXXX', searchAliases: 'uae emirates dubai' },
  { code: 'OM', name: 'Оман', dialCode: '+968', flag: '🇴🇲', mask: 'XXXX XXXX', searchAliases: 'oman' },
  { code: 'KY', name: 'Каймановы Острова', dialCode: '+1345', flag: '🇰🇾', mask: 'XXX XXXX', searchAliases: 'cayman islands' },
  { code: 'CK', name: 'Острова Кука', dialCode: '+682', flag: '🇨🇰', mask: 'XX XXX', searchAliases: 'cook islands' },
  { code: 'PK', name: 'Пакистан', dialCode: '+92', flag: '🇵🇰', mask: 'XXX XXXXXXX', searchAliases: 'pakistan' },
  { code: 'PW', name: 'Палау', dialCode: '+680', flag: '🇵🇼', mask: 'XXX XXXX', searchAliases: 'palau' },
  { code: 'PS', name: 'Палестина', dialCode: '+970', flag: '🇵🇸', mask: 'XXX XXX XXX', searchAliases: 'palestine' },
  { code: 'PA', name: 'Панама', dialCode: '+507', flag: '🇵🇦', mask: 'XXXX XXXX', searchAliases: 'panama' },
  { code: 'PG', name: 'Папуа — Новая Гвинея', dialCode: '+675', flag: '🇵🇬', mask: 'XXXX XXXX', searchAliases: 'papua new guinea' },
  { code: 'PY', name: 'Парагвай', dialCode: '+595', flag: '🇵🇾', mask: 'XXX XXX XXX', searchAliases: 'paraguay' },
  { code: 'PE', name: 'Перу', dialCode: '+51', flag: '🇵🇪', mask: 'XXX XXX XXX', searchAliases: 'peru' },
  { code: 'PT', name: 'Португалия', dialCode: '+351', flag: '🇵🇹', mask: 'XXX XXX XXX', searchAliases: 'portugal' },
  { code: 'PR', name: 'Пуэрто-Рико', dialCode: '+1787', flag: '🇵🇷', mask: 'XXX XXXX', searchAliases: 'puerto rico' },
  { code: 'RE', name: 'Реюньон', dialCode: '+262', flag: '🇷🇪', mask: 'XXX XX XX XX', searchAliases: 'reunion' },
  { code: 'RW', name: 'Руанда', dialCode: '+250', flag: '🇷🇼', mask: 'XXX XXX XXX', searchAliases: 'rwanda' },
  { code: 'RO', name: 'Румыния', dialCode: '+40', flag: '🇷🇴', mask: 'XXX XXX XXX', searchAliases: 'romania' },
  { code: 'SV', name: 'Сальвадор', dialCode: '+503', flag: '🇸🇻', mask: 'XXXX XXXX', searchAliases: 'el salvador' },
  { code: 'WS', name: 'Самоа', dialCode: '+685', flag: '🇼🇸', mask: 'XX XXXX', searchAliases: 'samoa' },
  { code: 'SM', name: 'Сан-Марино', dialCode: '+378', flag: '🇸🇲', mask: 'XXXX XXXXXX', searchAliases: 'san marino' },
  { code: 'ST', name: 'Сан-Томе и Принсипи', dialCode: '+239', flag: '🇸🇹', mask: 'XXX XXXX', searchAliases: 'sao tome principe' },
  { code: 'SA', name: 'Саудовская Аравия', dialCode: '+966', flag: '🇸🇦', mask: 'XX XXX XXXX', searchAliases: 'saudi arabia' },
  { code: 'MK', name: 'Северная Македония', dialCode: '+389', flag: '🇲🇰', mask: 'XX XXX XXX', searchAliases: 'north macedonia' },
  { code: 'SC', name: 'Сейшелы', dialCode: '+248', flag: '🇸🇨', mask: 'X XXX XXX', searchAliases: 'seychelles' },
  { code: 'SN', name: 'Сенегал', dialCode: '+221', flag: '🇸🇳', mask: 'XX XXX XX XX', searchAliases: 'senegal' },
  { code: 'VC', name: 'Сент-Винсент и Гренадины', dialCode: '+1784', flag: '🇻🇨', mask: 'XXX XXXX', searchAliases: 'saint vincent grenadines' },
  { code: 'KN', name: 'Сент-Китс и Невис', dialCode: '+1869', flag: '🇰🇳', mask: 'XXX XXXX', searchAliases: 'saint kitts nevis' },
  { code: 'LC', name: 'Сент-Люсия', dialCode: '+1758', flag: '🇱🇨', mask: 'XXX XXXX', searchAliases: 'saint lucia' },
  { code: 'RS', name: 'Сербия', dialCode: '+381', flag: '🇷🇸', mask: 'XX XXX XXXX', searchAliases: 'serbia srbija' },
  { code: 'SG', name: 'Сингапур', dialCode: '+65', flag: '🇸🇬', mask: 'XXXX XXXX', searchAliases: 'singapore' },
  { code: 'SY', name: 'Сирия', dialCode: '+963', flag: '🇸🇾', mask: 'XXX XXX XXX', searchAliases: 'syria' },
  { code: 'SK', name: 'Словакия', dialCode: '+421', flag: '🇸🇰', mask: 'XXX XXX XXX', searchAliases: 'slovakia' },
  { code: 'SI', name: 'Словения', dialCode: '+386', flag: '🇸🇮', mask: 'XX XXX XXX', searchAliases: 'slovenia' },
  { code: 'SB', name: 'Соломоновы Острова', dialCode: '+677', flag: '🇸🇧', mask: 'XXX XXXX', searchAliases: 'solomon islands' },
  { code: 'SO', name: 'Сомали', dialCode: '+252', flag: '🇸🇴', mask: 'XX XXX XXX', searchAliases: 'somalia' },
  { code: 'SD', name: 'Судан', dialCode: '+249', flag: '🇸🇩', mask: 'XX XXX XXXX', searchAliases: 'sudan' },
  { code: 'SR', name: 'Суринам', dialCode: '+597', flag: '🇸🇷', mask: 'XXX XXXX', searchAliases: 'suriname' },
  { code: 'SL', name: 'Сьерра-Леоне', dialCode: '+232', flag: '🇸🇱', mask: 'XX XXX XXX', searchAliases: 'sierra leone' },
  { code: 'TJ', name: 'Таджикистан', dialCode: '+992', flag: '🇹🇯', mask: 'XX XXX XX XX', searchAliases: 'tajikistan' },
  { code: 'TH', name: 'Таиланд', dialCode: '+66', flag: '🇹🇭', mask: 'XX XXX XXXX', searchAliases: 'thailand' },
  { code: 'TW', name: 'Тайвань', dialCode: '+886', flag: '🇹🇼', mask: 'XXX XXX XXX', searchAliases: 'taiwan' },
  { code: 'TZ', name: 'Танзания', dialCode: '+255', flag: '🇹🇿', mask: 'XX XXX XXXX', searchAliases: 'tanzania' },
  { code: 'TC', name: 'Тёркс и Кайкос', dialCode: '+1649', flag: '🇹🇨', mask: 'XXX XXXX', searchAliases: 'turks caicos' },
  { code: 'TG', name: 'Того', dialCode: '+228', flag: '🇹🇬', mask: 'XX XX XX XX', searchAliases: 'togo' },
  { code: 'TO', name: 'Тонга', dialCode: '+676', flag: '🇹🇴', mask: 'XXX XXXX', searchAliases: 'tonga' },
  { code: 'TT', name: 'Тринидад и Тобаго', dialCode: '+1868', flag: '🇹🇹', mask: 'XXX XXXX', searchAliases: 'trinidad tobago' },
  { code: 'TN', name: 'Тунис', dialCode: '+216', flag: '🇹🇳', mask: 'XX XXX XXX', searchAliases: 'tunisia' },
  { code: 'TM', name: 'Туркменистан', dialCode: '+993', flag: '🇹🇲', mask: 'XX XX XX XX', searchAliases: 'turkmenistan' },
  { code: 'TR', name: 'Турция', dialCode: '+90', flag: '🇹🇷', mask: 'XXX XXX XX XX', searchAliases: 'turkey turkiye' },
  { code: 'UG', name: 'Уганда', dialCode: '+256', flag: '🇺🇬', mask: 'XXX XXXXXX', searchAliases: 'uganda' },
  { code: 'UY', name: 'Уругвай', dialCode: '+598', flag: '🇺🇾', mask: 'XX XXX XXX', searchAliases: 'uruguay' },
  { code: 'FO', name: 'Фарерские Острова', dialCode: '+298', flag: '🇫🇴', mask: 'XX XX XX', searchAliases: 'faroe islands' },
  { code: 'FM', name: 'Микронезия', dialCode: '+691', flag: '🇫🇲', mask: 'XXX XXXX', searchAliases: 'micronesia' },
  { code: 'FJ', name: 'Фиджи', dialCode: '+679', flag: '🇫🇯', mask: 'XXX XXXX', searchAliases: 'fiji' },
  { code: 'PH', name: 'Филиппины', dialCode: '+63', flag: '🇵🇭', mask: 'XXX XXX XXXX', searchAliases: 'philippines' },
  { code: 'FI', name: 'Финляндия', dialCode: '+358', flag: '🇫🇮', mask: 'XX XXX XXXX', searchAliases: 'finland suomi' },
  { code: 'FR', name: 'Франция', dialCode: '+33', flag: '🇫🇷', mask: 'X XX XX XX XX', searchAliases: 'france' },
  { code: 'GF', name: 'Французская Гвиана', dialCode: '+594', flag: '🇬🇫', mask: 'XXX XX XX XX', searchAliases: 'french guiana' },
  { code: 'PF', name: 'Французская Полинезия', dialCode: '+689', flag: '🇵🇫', mask: 'XX XX XX XX', searchAliases: 'french polynesia tahiti' },
  { code: 'HR', name: 'Хорватия', dialCode: '+385', flag: '🇭🇷', mask: 'XX XXX XXXX', searchAliases: 'croatia hrvatska' },
  { code: 'CF', name: 'ЦАР', dialCode: '+236', flag: '🇨🇫', mask: 'XX XX XX XX', searchAliases: 'central african republic' },
  { code: 'TD', name: 'Чад', dialCode: '+235', flag: '🇹🇩', mask: 'XX XX XX XX', searchAliases: 'chad' },
  { code: 'ME', name: 'Черногория', dialCode: '+382', flag: '🇲🇪', mask: 'XX XXX XXX', searchAliases: 'montenegro crna gora' },
  { code: 'CZ', name: 'Чехия', dialCode: '+420', flag: '🇨🇿', mask: 'XXX XXX XXX', searchAliases: 'czechia czech republic' },
  { code: 'CL', name: 'Чили', dialCode: '+56', flag: '🇨🇱', mask: 'X XXXX XXXX', searchAliases: 'chile' },
  { code: 'CH', name: 'Швейцария', dialCode: '+41', flag: '🇨🇭', mask: 'XX XXX XX XX', searchAliases: 'switzerland schweiz' },
  { code: 'SE', name: 'Швеция', dialCode: '+46', flag: '🇸🇪', mask: 'XX XXX XX XX', searchAliases: 'sweden sverige' },
  { code: 'LK', name: 'Шри-Ланка', dialCode: '+94', flag: '🇱🇰', mask: 'XX XXX XXXX', searchAliases: 'sri lanka' },
  { code: 'EC', name: 'Эквадор', dialCode: '+593', flag: '🇪🇨', mask: 'XX XXX XXXX', searchAliases: 'ecuador' },
  { code: 'GQ', name: 'Экваториальная Гвинея', dialCode: '+240', flag: '🇬🇶', mask: 'XXX XXX XXX', searchAliases: 'equatorial guinea' },
  { code: 'ER', name: 'Эритрея', dialCode: '+291', flag: '🇪🇷', mask: 'X XXX XXX', searchAliases: 'eritrea' },
  { code: 'SZ', name: 'Эсватини', dialCode: '+268', flag: '🇸🇿', mask: 'XXXX XXXX', searchAliases: 'eswatini swaziland' },
  { code: 'EE', name: 'Эстония', dialCode: '+372', flag: '🇪🇪', mask: 'XXXX XXXX', searchAliases: 'estonia eesti' },
  { code: 'ET', name: 'Эфиопия', dialCode: '+251', flag: '🇪🇹', mask: 'XX XXX XXXX', searchAliases: 'ethiopia' },
  { code: 'ZA', name: 'ЮАР', dialCode: '+27', flag: '🇿🇦', mask: 'XX XXX XXXX', searchAliases: 'south africa' },
  { code: 'KR', name: 'Южная Корея', dialCode: '+82', flag: '🇰🇷', mask: 'XX XXXX XXXX', searchAliases: 'south korea' },
  { code: 'SS', name: 'Южный Судан', dialCode: '+211', flag: '🇸🇸', mask: 'XX XXX XXXX', searchAliases: 'south sudan' },
  { code: 'JM', name: 'Ямайка', dialCode: '+1876', flag: '🇯🇲', mask: 'XXX XXXX', searchAliases: 'jamaica' },
  { code: 'JP', name: 'Япония', dialCode: '+81', flag: '🇯🇵', mask: 'XX XXXX XXXX', searchAliases: 'japan nippon' },
];

// Пре-сортированный список по длине кода страны (для точного авто-определения префикса)
const COUNTRIES_BY_DIAL_LENGTH = [...COUNTRIES_LIST].sort(
  (a, b) => b.dialCode.length - a.dialCode.length
);

// Автоопределение страны по часовому поясу и языку браузера/телефона
export function detectDefaultCountry(): CountryItem {
  const tz = Intl.DateTimeFormat().resolvedOptions().timeZone || '';
  const lang = (typeof navigator !== 'undefined' ? navigator.language || '' : '').toUpperCase();
  if (tz.includes('Kiev') || tz.includes('Kyiv') || lang.includes('UK')) {
    return COUNTRIES_LIST[0]; // Украина +380
  }
  if (tz.includes('Warsaw') || lang.includes('PL')) return COUNTRIES_LIST[1];
  if (tz.includes('Berlin') || lang.includes('DE')) return COUNTRIES_LIST[2];
  if (tz.includes('Almaty') || tz.includes('Astana')) return COUNTRIES_LIST[3];
  return COUNTRIES_LIST[0];
}

// Форматирование цифр строго по маске страны
export function formatPhoneByMask(rawDigits: string, mask: string): string {
  const digits = rawDigits.replace(/\D/g, '');
  let result = '';
  let digitIndex = 0;
  for (let i = 0; i < mask.length && digitIndex < digits.length; i++) {
    if (mask[i] === 'X') {
      result += digits[digitIndex++];
    } else {
      result += mask[i];
    }
  }
  if (digitIndex < digits.length) {
    result += ' ' + digits.slice(digitIndex);
  }
  return result;
}

// Преобразование маски в наглядный плейсхолдер (например, 'XX XXX XX XX' -> '99 123 45 67')
export function getPhonePlaceholder(country: CountryItem): string {
  if (country.code === 'UA') return '99 123 45 67';
  const sampleDigits = '991234567890';
  let idx = 0;
  let out = '';
  for (let i = 0; i < country.mask.length; i++) {
    if (country.mask[i] === 'X') {
      out += sampleDigits[idx % sampleDigits.length];
      idx += 1;
    } else {
      out += country.mask[i];
    }
  }
  return out;
}

function resolveSharedDialCountry(
  dialCode: string,
  localDigits: string,
  currentCountry: CountryItem
): CountryItem {
  if (dialCode === '+7') {
    // Префиксы мобильных операторов Казахстана: 70x, 747, 771, 775, 776, 777, 778
    if (/^(70[0-8]|747|771|77[5-8])/.test(localDigits)) {
      return COUNTRIES_LIST.find((c) => c.code === 'KZ') ?? currentCountry;
    }
    if (currentCountry.dialCode === '+7') {
      return currentCountry;
    }
    return COUNTRIES_LIST.find((c) => c.code === 'RU') ?? COUNTRIES_LIST.find((c) => c.code === 'KZ') ?? COUNTRIES_LIST[0];
  }
  if (dialCode === '+1') {
    if (currentCountry.dialCode === '+1') {
      return currentCountry;
    }
    return COUNTRIES_LIST.find((c) => c.code === 'US') ?? COUNTRIES_LIST[0];
  }
  return COUNTRIES_LIST.find((c) => c.dialCode === dialCode) ?? currentCountry;
}

/**
 * Разбирает полный вставленный или введённый с '+' номер телефона:
 * находит самую длинную подходящую страну по dialCode и возвращает её + локальные цифры без дублирования кода.
 */
export function parseInternationalPhone(
  rawInput: string,
  currentCountry: CountryItem,
  options?: {allowBareDialCode?: boolean}
): {matched: boolean; country: CountryItem; localDigits: string} {
  const trimmed = rawInput.trim();
  const hasPlus = trimmed.startsWith('+');
  let digits = trimmed.replace(/\D/g, '');

  if (!digits) {
    return {matched: false, country: currentCountry, localDigits: ''};
  }

  // Международный префикс 00... (часто используется в Европе)
  let explicitIntl = hasPlus;
  if (!explicitIntl && digits.startsWith('00') && digits.length > 8) {
    digits = digits.slice(2);
    explicitIntl = true;
  }

  const allowBare = Boolean(options?.allowBareDialCode);
  const currentCodeDigits = currentCountry.dialCode.slice(1);

  // Если вставлен длинный номер без '+', который начинается с кода текущей страны
  if (!explicitIntl && allowBare && digits.length >= currentCodeDigits.length + 7) {
    if (digits.startsWith(currentCodeDigits)) {
      return {
        matched: true,
        country: currentCountry,
        localDigits: digits.slice(currentCodeDigits.length),
      };
    }
  }

  if (explicitIntl || (allowBare && digits.length >= 10)) {
    for (const candidate of COUNTRIES_BY_DIAL_LENGTH) {
      const codeDigits = candidate.dialCode.slice(1);
      if (digits.startsWith(codeDigits)) {
        const rest = digits.slice(codeDigits.length);
        // Для голого номера без '+' не переключаем страну, если остаток слишком короткий
        if (!explicitIntl && rest.length < 7) {
          continue;
        }
        const resolved = resolveSharedDialCountry(
          candidate.dialCode,
          rest,
          currentCountry
        );
        return {
          matched: true,
          country: resolved,
          localDigits: rest,
        };
      }
    }
  }

  return {matched: false, country: currentCountry, localDigits: digits};
}

/**
 * Поиск стран по названию (RU), латинским алиасам, ISO-коду или телефонному коду (+380, 48).
 */
export function filterCountries(query: string): CountryItem[] {
  const q = query.trim().toLowerCase();
  if (!q) return COUNTRIES_LIST;
  const qDigits = q.replace(/\D/g, '');

  return COUNTRIES_LIST.filter((c) => {
    if (c.name.toLowerCase().includes(q)) return true;
    if (c.code.toLowerCase().includes(q)) return true;
    if (c.searchAliases && c.searchAliases.toLowerCase().includes(q)) return true;
    if (c.dialCode.toLowerCase().includes(q)) return true;
    if (qDigits && c.dialCode.slice(1).includes(qDigits)) return true;
    return false;
  });
}

export function getMaxLocalDigits(country: CountryItem): number {
  const maskDigits = (country.mask.match(/X/g) || []).length;
  // Запас на редкие более длинные номера, но без бесконечного мусора
  return Math.max(maskDigits + 3, 12);
}
