Pod::Spec.new do |s|
  s.name = 'StudioPrivacy'
  s.version = '1.0.0'
  s.summary = 'Foreground privacy cover for Nayra Studio'
  s.homepage = 'https://github.com/jcamposv/nayra-app'
  s.license = { :type => 'MIT' }
  s.author = 'Nayra'
  s.source = { :git => 'https://github.com/jcamposv/nayra-app.git' }
  s.platform = :ios, '16.4'
  s.static_framework = true
  s.dependency 'ExpoModulesCore'
  s.source_files = '**/*.swift'
end
