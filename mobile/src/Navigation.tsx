import { NavigationContainer } from '@react-navigation/native';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import { createBottomTabNavigator } from '@react-navigation/bottom-tabs';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import type { PublicRung } from './api';
import { colors, font } from './theme';

import OnboardingScreen from './screens/OnboardingScreen';
import HomeScreen from './screens/HomeScreen';
import PromptScreen from './screens/PromptScreen';
import PlayScreen from './screens/PlayScreen';
import ResultScreen from './screens/ResultScreen';
import DuelScreen from './screens/DuelScreen';
import ProfileScreen from './screens/ProfileScreen';
import LeaderboardScreen from './screens/LeaderboardScreen';
import CommunityScreen from './screens/CommunityScreen';
import AvatarStudioScreen from './screens/AvatarStudioScreen';
import AchievementScreen from './screens/AchievementScreen';
import NotificationSettingsScreen from './screens/NotificationSettingsScreen';

const TIER_COUNT = 15;

export type RootStackParamList = {
  Onboarding: undefined;
  Tabs: undefined;
  Play: { runId: string; firstRung: PublicRung; local?: boolean };
  Result: { runId: string; local?: boolean };
  Leaderboard: undefined;
  Community: undefined;
  AvatarStudio: undefined;
  Achievement: undefined;
  Notifications: undefined;
};

type TabParamList = {
  Home: undefined;
  Create: undefined;
  Duels: undefined;
  Profile: undefined;
};

const Stack = createNativeStackNavigator<RootStackParamList>();
const Tab = createBottomTabNavigator<TabParamList>();

// Maps a profile-menu key to the screen it opens.
const PROFILE_ROUTES: Record<string, keyof RootStackParamList> = {
  journey: 'Leaderboard',
  techniques: 'AvatarStudio',
  history: 'Community',
  code: 'Achievement',
  settings: 'Notifications',
};

function Tabs() {
  return (
    <Tab.Navigator
      screenOptions={({ route }) => ({
        headerShown: false,
        tabBarActiveTintColor: colors.crimson,
        tabBarInactiveTintColor: colors.inkFaint,
        tabBarStyle: {
          backgroundColor: colors.paper,
          borderTopColor: colors.line,
          height: 64,
          paddingTop: 6,
          paddingBottom: 10,
        },
        tabBarLabelStyle: { fontFamily: font.semi, fontSize: 11 },
        tabBarIcon: ({ color, size }) => {
          const icons: Record<keyof TabParamList, keyof typeof MaterialCommunityIcons.glyphMap> = {
            Home: 'home-variant',
            Create: 'feather',
            Duels: 'sword-cross',
            Profile: 'account',
          };
          return <MaterialCommunityIcons name={icons[route.name]} size={size} color={color} />;
        },
      })}
    >
      <Tab.Screen name="Home">
        {({ navigation }) => (
          <HomeScreen
            onBegin={() => navigation.navigate('Create')}
            onOpenClimb={(runId) => navigation.getParent()?.navigate('Result', { runId })}
          />
        )}
      </Tab.Screen>
      <Tab.Screen name="Create" options={{ title: 'Climb' }}>
        {({ navigation }) => (
          <PromptScreen
            onStarted={(runId, firstRung, local) =>
              navigation.getParent()?.navigate('Play', { runId, firstRung, local })
            }
          />
        )}
      </Tab.Screen>
      <Tab.Screen name="Duels" component={DuelScreen} />
      <Tab.Screen name="Profile">
        {({ navigation }) => (
          <ProfileScreen
            onOpen={(key) => {
              const route = PROFILE_ROUTES[key];
              if (route) navigation.getParent()?.navigate(route);
            }}
          />
        )}
      </Tab.Screen>
    </Tab.Navigator>
  );
}

function PlayRoute({ navigation, route }: NativeStackScreenProps<RootStackParamList, 'Play'>) {
  return (
    <PlayScreen
      runId={route.params.runId}
      firstRung={route.params.firstRung}
      tierCount={TIER_COUNT}
      local={route.params.local}
      onFinished={() =>
        navigation.replace('Result', { runId: route.params.runId, local: route.params.local })
      }
    />
  );
}

function ResultRoute({ navigation, route }: NativeStackScreenProps<RootStackParamList, 'Result'>) {
  return (
    <ResultScreen
      runId={route.params.runId}
      local={route.params.local}
      onRestart={() => navigation.navigate('Tabs')}
    />
  );
}

export default function Navigation() {
  return (
    <SafeAreaProvider>
      <NavigationContainer>
        <Stack.Navigator initialRouteName="Onboarding" screenOptions={{ headerShown: false }}>
          <Stack.Screen name="Onboarding">
            {({ navigation }) => <OnboardingScreen onBegin={() => navigation.replace('Tabs')} />}
          </Stack.Screen>
          <Stack.Screen name="Tabs" component={Tabs} />
          <Stack.Screen name="Play" component={PlayRoute} />
          <Stack.Screen name="Result" component={ResultRoute} />
          <Stack.Screen name="Leaderboard" component={LeaderboardScreen} />
          <Stack.Screen name="Community" component={CommunityScreen} />
          <Stack.Screen name="AvatarStudio" component={AvatarStudioScreen} />
          <Stack.Screen name="Notifications">
            {({ navigation }) => <NotificationSettingsScreen onBack={() => navigation.goBack()} />}
          </Stack.Screen>
          <Stack.Screen name="Achievement">
            {({ navigation }) => <AchievementScreen onClose={() => navigation.goBack()} />}
          </Stack.Screen>
        </Stack.Navigator>
      </NavigationContainer>
    </SafeAreaProvider>
  );
}
