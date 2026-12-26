import Matching.Execution.Laws
import Matching.Execution.Debug

namespace Ordered.Demo

-- View 1 adds ten, 2 adds twenty, 3 doubles, 4 faults and 5 loops.
-- Slots 0 and 1 select different children. Slot 2 is absent.
def world : World Nat where
  root := 1
  select i x := if i < 2 then some (x+i) else none
  view i x := match i with
    | 1 => .done (x+10)
    | 2 => .done (x+20)
    | 3 => .done (2*x)
    | 4 => .fault 17
    | 5 => .diverges
    | _ => .done x

abbrev A := Arm Nat Nat Nat Nat
abbrev Obs := Report Nat Nat Nat
def getBound (env : Env Nat) := (env.headD (0,999)).2
def arm (p : Pat Nat) (event : Nat) (ok : Exit Bool := .ok true) : A :=
  ⟨p,fun _ s => ⟨[event],s+1,ok⟩,
    fun env s => ⟨[100+s],s,.ok (getBound env)⟩⟩
def last (s : Nat) : Action Nat Nat Nat := ⟨[500],s,.ok 500⟩
def go (as : List A) : Obs := execute world last as 0
def key (i : Nat) (p : Path := []) : Event Nat := .force ⟨p,i⟩
def yes : Pat Nat := .bind 0
def miss : Pat Nat := .test (fun _ => .done false)
def nested (i : Nat) : Pat Nat := .via i (.via 3 yes)

-- The winning arm sees the first guard's state change. Neither the
-- later fault nor the looping alternative is reached.
theorem guardedReuse :
    go [arm (.alt (nested 1) (.via 5 yes)) 7 (.ok false),
        arm (nested 1) 8, arm (.via 4 yes) 9] =
    ⟨[key 1, key 3 [.via 1], .effect 7, .effect 8, .effect 102],2,.ok 22⟩ := by
  decide

-- Same inner declaration, different parents. A key based only on the
-- inner view or the depth would reuse 22 instead of producing 42.
theorem parents :
    go [arm (nested 1) 7 (.ok false), arm (nested 2) 8] =
    ⟨[key 1, key 3 [.via 1], .effect 7, key 2, key 3 [.via 2],
      .effect 8, .effect 102],2,.ok 42⟩ := by decide

-- Revisit the first path after another guard and another path.
theorem interleaved :
    go [arm (nested 1) 7 (.ok false), arm (nested 2) 8 (.ok false),
        arm (nested 1) 9] =
    ⟨[key 1, key 3 [.via 1], .effect 7, key 2, key 3 [.via 2],
      .effect 8, .effect 9, .effect 103],3,.ok 22⟩ := by decide

-- Both alternatives bind name 0. The abandoned binding must not leak
-- into the second one. Only the first successful view result survives.
def retryArm : A :=
  {arm (.alt (.both (.slot 1 yes) (.via 1 miss)) (.via 1 yes)) 6 with
    body := fun env s => ⟨[env.length],s,.ok (getBound env)⟩}

theorem retry :
    go [retryArm] = ⟨[key 1,.effect 6,.effect 1],1,.ok 11⟩ := by decide

-- A false guard consumes the whole arm even if its right alternative
-- would have produced a different binding that satisfies the guard.
def choice : A :=
  {arm (.alt (.slot 0 yes) (.slot 1 yes)) 3 with
    guard := fun env s => ⟨[getBound env],s+1,.ok (getBound env == 2)⟩}

theorem noAlternativeRetry :
    go [choice] = ⟨[.effect 1,.effect 500],1,.ok 500⟩ := by decide

-- Missing slot and failed first sibling suppress the unreached views.
theorem siblings :
    go [arm (.both (.slot 0 (.via 3 miss)) (.via 4 yes)) 1,
        arm (.slot 2 (.via 5 yes)) 2, arm (.slot 1 (.via 3 yes)) 3] =
    ⟨[key 3 [.slot 0],key 3 [.slot 1],.effect 3,.effect 101],1,.ok 4⟩ := by decide

theorem earlierWins :
    go [arm yes 1,arm (.via 4 yes) 2,arm (.via 5 yes) 3] =
    ⟨[.effect 1,.effect 101],1,.ok 1⟩ := by decide

theorem unusedButReached :
    go [arm (.via 4 .wild) 1,arm yes 2] =
    ⟨[key 4],0,.fault 17⟩ := by decide

theorem nestedLoop :
    go [arm (.via 1 (.alt (.via 5 yes) yes)) 1,arm yes 2] =
    ⟨[key 1,key 5 [.via 1]],0,.diverges⟩ := by decide

theorem expectedFailure :
    go [arm (nested 1) 1 (.expected 11),arm (.via 4 yes) 2] =
    ⟨[key 1,key 3 [.via 1],.effect 1],1,.expected 11⟩ := by decide

theorem guardFault :
    go [arm yes 1 (.ok false),arm yes 2 (.fault 12),arm (.via 4 yes) 3] =
    ⟨[.effect 1,.effect 2],2,.fault 12⟩ := by decide

theorem guardDiverges :
    go [arm yes 1 .diverges,arm yes 2] =
    ⟨[.effect 1],1,.diverges⟩ := by decide

def diagnostic : Diagnostics Nat Nat Nat :=
  fun k _ _ => ([200+k.id],if k.id == 2 then .fault 201 else .done ())

def dev (as : List A) : Obs := debugRun world diagnostic (compile world last as 0) []

theorem debugOnce :
    dev [arm (nested 1) 1 (.ok false),arm (nested 1) 2] =
    ⟨[key 1,.effect 201,key 3 [.via 1],.effect 203,.effect 1,.effect 2,.effect 102],
      2,.ok 22⟩ := by decide

theorem debugStops :
    dev [arm yes 1 (.ok false),arm (nested 2) 2,arm yes 3] =
    ⟨[.effect 1,key 2,.effect 202],1,.fault 201⟩ := by decide

end Ordered.Demo
