# Готовит ios/ к App Store: манифест конфиденциальности, только iPhone, номер версии, команда разработчика.
# Запуск: SHUT_VERSION=1.0.0 SHUT_BUILD=12 APPLE_TEAM_ID=XXXXXXXXXX ruby scripts/ios-store.rb
require 'xcodeproj'
require 'fileutils'
root = File.expand_path('..', __dir__)
proj = Xcodeproj::Project.open(File.join(root, 'ios/App/App.xcodeproj'))
app = proj.targets.find { |t| t.name == 'App' } or abort 'Нет цели App'
FileUtils.cp(File.join(root, 'native/ios-store/PrivacyInfo.xcprivacy'), File.join(root, 'ios/App/App/PrivacyInfo.xcprivacy'))
group = proj.main_group.find_subpath('App', false)
unless group.files.any? { |f| f.path == 'PrivacyInfo.xcprivacy' }
  app.resources_build_phase.add_file_reference(group.new_file('PrivacyInfo.xcprivacy'))
end
# Пояснения к разрешениям: в Info.plist русские, для остальных языков — английские
TEXTS = {
  'en' => { 'NSFaceIDUsageDescription' => 'Face ID unlocks your vault without typing the master password.', 'NSCameraUsageDescription' => 'The camera scans the sign-in QR code and loyalty card barcodes.', 'NSMicrophoneUsageDescription' => 'The microphone lets you dictate a task or note.', 'NSSpeechRecognitionUsageDescription' => 'Speech recognition turns your dictation into the text of a task or note.' },
  'ru' => { 'NSFaceIDUsageDescription' => 'Face ID открывает сейф без ввода мастер-пароля.', 'NSCameraUsageDescription' => 'Камера нужна, чтобы отсканировать QR-код для входа и штрихкоды карт.', 'NSMicrophoneUsageDescription' => 'Микрофон нужен, чтобы надиктовать задачу или заметку.', 'NSSpeechRecognitionUsageDescription' => 'Распознавание речи превращает надиктованное в текст задачи или заметки.' }
}
unless group.children.any? { |c| c.display_name == 'InfoPlist.strings' }
  vg = group.new_variant_group('InfoPlist.strings')
  TEXTS.each do |l, kv|
    dir = File.join(root, 'ios/App/App', "#{l}.lproj")
    FileUtils.mkdir_p(dir)
    File.write(File.join(dir, 'InfoPlist.strings'), kv.map { |k, v| "\"#{k}\" = \"#{v}\";\n" }.join)
    vg.new_file("#{l}.lproj/InfoPlist.strings").name = l
  end
  app.resources_build_phase.add_file_reference(vg)
  proj.root_object.known_regions = (proj.root_object.known_regions + %w[en ru]).uniq
end
app.build_configurations.each do |c|
  s = c.build_settings
  s['TARGETED_DEVICE_FAMILY'] = '1'
  s['PRODUCT_BUNDLE_IDENTIFIER'] = ENV['SHUT_APP_ID'] unless (ENV['SHUT_APP_ID'] || '').empty?
  s['MARKETING_VERSION'] = ENV['SHUT_VERSION'] || '1.0.0'
  s['CURRENT_PROJECT_VERSION'] = ENV['SHUT_BUILD'] || '1'
  s['CODE_SIGN_STYLE'] = 'Automatic'
  s['DEVELOPMENT_TEAM'] = ENV['APPLE_TEAM_ID'] unless (ENV['APPLE_TEAM_ID'] || '').empty?
end
proj.save
puts 'ios: готов для App Store'
