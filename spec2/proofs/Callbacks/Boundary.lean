import Callbacks.Construction
namespace CallStudy
namespace Boundary
open Construction Spine

-- No outer destination. Sources have already been collected at the sites
-- where their conversions are legal.
theorem supplied (ps : Parts) (u : T) :
    finish ps none = some u ↔ accepts ps u ∧ ∃ p ∈ ps, p.2 = u := by
  rw [Construction.exact]
  change (_ ∧ _ ∧ _) ↔ _
  constructor
  · exact fun h => ⟨h.1,h.2.1⟩
  · rintro ⟨h,⟨p,m,rfl⟩⟩
    exact ⟨h,⟨p,m,rfl⟩,fun _ g => (g p m).1⟩

theorem throughStorage (ps : Parts) (t u : T) (h : finish ps none = some t) :
    fits true t u ↔ accepts ps u ∧ ¬(t = 2 ∧ u = 3) := by
  have ht := ((supplied ps t).mp h).1
  constructor
  · intro ok
    refine ⟨fun p m => ?_,?_⟩
    · have a := ht p m
      have b : fits p.1 t u := ⟨ok.1,fun _ => ok.2 rfl⟩
      exact Friendly.trans a b
    · rintro ⟨rfl,rfl⟩
      exact ok.2 rfl rfl rfl
  · rintro ⟨ok,ex⟩
    refine ⟨witness h ok,fun _ eq bad => ?_⟩
    apply ex
    exact ⟨Fin.ext eq,Fin.ext bad⟩

-- Completing an independently finishable subgroup early cannot rescue a
-- rejection or select a different successful type. It can lose one case.
theorem boundary (ps qs : Parts) (t u : T) (h : finish ps none = some t) :
    finish ((true,t) :: qs) none = some u ↔
    finish (ps ++ qs) none = some u ∧ ¬(t = 2 ∧ u = 3) := by
  have ⟨hp,mp⟩ := (supplied ps t).mp h
  have top : ∀ p ∈ ps, p.2 ≤ t := fun p m => (hp p m).1
  have lo : accepts ps u → t ≤ u := witness h
  rw [supplied, supplied]
  have split : accepts (ps ++ qs) u ↔ accepts ps u ∧ accepts qs u := by
    simp [accepts,or_imp,forall_and]
  have cons : accepts ((true,t) :: qs) u ↔ fits true t u ∧ accepts qs u := by
    simp [accepts]
  rw [cons,split,throughStorage ps t u h]
  simp only [List.mem_cons,List.mem_append,or_and_right,exists_or,exists_eq_left]
  grind

#guard finish [(false,2),(true,0),(true,3)] none == some 3
#guard finish [(true,2),(true,3)] none == none
#guard finish [(true,1),(true,3)] none == some 3
#guard finish [(true,2),(true,2)] none == some 2
end Boundary
end CallStudy
