# Добавляет в ios/App цель ShutWidget (виджет на главном экране). Запуск: ruby scripts/ios-widget.rb — после npx cap sync ios.
# Повторный запуск ничего не ломает.
require 'xcodeproj'
require 'fileutils'
root = File.expand_path('..', __dir__)
proj = Xcodeproj::Project.open(File.join(root, 'ios/App/App.xcodeproj'))
app = proj.targets.find { |t| t.name == 'App' } or abort 'Нет цели App'
if proj.targets.any? { |t| t.name == 'ShutWidget' }
  puts 'ios-widget: уже добавлен'
  exit
end
dir = File.join(root, 'ios/App/ShutWidget')
FileUtils.mkdir_p(dir)
src = Dir[File.join(root, 'native/ios-widget/*.swift')] + [File.join(root, 'native/shut-keychain/ios/Sources/ShutKeychainPlugin/ShutWidgetStore.swift')]
FileUtils.cp(src + [File.join(root, 'native/ios-widget/Info.plist')], dir)

ext = proj.new_target(:app_extension, 'ShutWidget', :ios, '15.0')
group = proj.main_group.new_group('ShutWidget', 'ShutWidget')
ext.add_file_references(src.map { |f| group.new_file(File.basename(f)) })
id = app.build_configurations.first.build_settings['PRODUCT_BUNDLE_IDENTIFIER']
ext.build_configurations.each do |c|
  a = app.build_configurations.find { |x| x.name == c.name }.build_settings
  c.build_settings.merge!(
    'PRODUCT_BUNDLE_IDENTIFIER' => "#{id}.widget", 'PRODUCT_NAME' => 'ShutWidget', 'INFOPLIST_FILE' => 'ShutWidget/Info.plist', 'GENERATE_INFOPLIST_FILE' => 'NO',
    'SWIFT_VERSION' => '5.0', 'TARGETED_DEVICE_FAMILY' => a['TARGETED_DEVICE_FAMILY'] || '1,2', 'APPLICATION_EXTENSION_API_ONLY' => 'YES', 'SKIP_INSTALL' => 'YES',
    'MARKETING_VERSION' => a['MARKETING_VERSION'] || '1.0', 'CURRENT_PROJECT_VERSION' => a['CURRENT_PROJECT_VERSION'] || '1', 'CODE_SIGN_STYLE' => 'Automatic',
    'LD_RUNPATH_SEARCH_PATHS' => ['$(inherited)', '@executable_path/Frameworks', '@executable_path/../../Frameworks']
  )
end
app.add_dependency(ext)
phase = app.new_copy_files_build_phase('Embed App Extensions')
phase.symbol_dst_subfolder_spec = :plug_ins
phase.add_file_reference(ext.product_reference).settings = { 'ATTRIBUTES' => ['RemoveHeadersOnCopy'] }
proj.save
puts "ios-widget: добавлен #{id}.widget"
