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
app.build_configurations.each do |c|
  s = c.build_settings
  s['TARGETED_DEVICE_FAMILY'] = '1'
  s['MARKETING_VERSION'] = ENV['SHUT_VERSION'] || '1.0.0'
  s['CURRENT_PROJECT_VERSION'] = ENV['SHUT_BUILD'] || '1'
  s['CODE_SIGN_STYLE'] = 'Automatic'
  s['DEVELOPMENT_TEAM'] = ENV['APPLE_TEAM_ID'] unless (ENV['APPLE_TEAM_ID'] || '').empty?
end
proj.save
puts 'ios: готов для App Store'
