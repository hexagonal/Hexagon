import Callbacks.Signatures
namespace CallStudy
namespace FinalCalls
open Spine Construction Closing

-- Each request retains its own site: false for a scalar conversion,
-- true for the permitted view under a stored wrapper.
def meets (rs : Parts) (t : T) := ∀ r ∈ rs, fits r.1 t r.2
instance (rs t) : Decidable (meets rs t) := by unfold meets; infer_instance

def checkAt (rs : Parts) (t : T) :=
  if meets rs t then Decision.fixed t else Decision.reject

def asked (rs : Parts) :=
  match (rs.map Prod.snd).min? with
  | none => Decision.pending []
  | some t => checkAt rs t

-- Only an actual request can be chosen. Incompatible stored views
-- cannot be repaired by inventing an unrequested lower scalar type.
theorem narrow (rs t) :
    asked rs = .fixed t ↔ (∃ r ∈ rs, r.2 = t) ∧ meets rs t := by
  have least : (rs.map Prod.snd).min? = some t ↔
      (∃ r ∈ rs, r.2 = t) ∧ ∀ r ∈ rs, t ≤ r.2 := by
    simp only [List.min?_eq_some_iff,List.mem_map]; grind
  have chosen : asked rs = .fixed t ↔ (rs.map Prod.snd).min? = some t ∧ meets rs t := by
    unfold asked checkAt
    split
    · simp_all
    · split <;> grind
  rw [chosen,least]
  exact ⟨fun w => ⟨w.1.1,w.2⟩,fun w => ⟨⟨w.1,fun r m => (w.2 r m).1⟩,w.2⟩⟩

def emptyEvidence (ps out : Parts) (d : Option T) := ps = [] ∧ out = [] ∧ d = none
instance (ps out d) : Decidable (emptyEvidence ps out d) := by unfold emptyEvidence; infer_instance

-- Closing.choose selects the destination, input, or supplied output.
-- A failed choice with evidence is final. No fallback to a reader.
def resolve (ps out rs : Parts) (d : Option T) :=
  if emptyEvidence ps out d then asked rs else
    match Closing.choose ps out [] d with
    | some t => checkAt rs t
    | none => Decision.reject

theorem fixed (ps out rs d t) :
    resolve ps out rs d = .fixed t ↔
    (if emptyEvidence ps out d then ∃ r ∈ rs, r.2 = t
     else Closing.choose ps out [] d = some t) ∧ meets rs t := by
  unfold resolve
  split
  · exact narrow rs t
  · unfold checkAt; split <;> grind

theorem pending (ps out rs d q) :
    resolve ps out rs d = .pending q ↔ emptyEvidence ps out d ∧ rs = [] ∧ q = [] := by
  unfold resolve asked checkAt
  split
  · cases k : (rs.map Prod.snd).min? with
    | none =>
      have e := List.min?_eq_none_iff.mp k
      simp_all
    | some t =>
      have ne : rs ≠ [] := by intro h; simp [h] at k
      simp only [ne, false_and, and_false, iff_false]; split <;> simp
  · split <;> grind

theorem orderIndependent (ps qs out alt rs ss : Parts) (d)
    (i : ps.Perm qs) (o : out.Perm alt) (r : rs.Perm ss) :
    resolve ps out rs d = resolve qs alt ss d := by
  have z : emptyEvidence ps out d ↔ emptyEvidence qs alt d := by
    simp only [emptyEvidence,← List.length_eq_zero_iff,i.length_eq,o.length_eq]
  have e : rs = [] ↔ ss = [] := by
    have := r.length_eq
    simp only [← List.length_eq_zero_iff]; omega
  have f (t) : resolve ps out rs d = .fixed t ↔ resolve qs alt ss d = .fixed t := by
    simp only [fixed,z,Closing.order _ _ _ _ _ _ d i o (List.Perm.refl []),meets,r.mem_iff]
  have p (q) : resolve ps out rs d = .pending q ↔ resolve qs alt ss d = .pending q := by
    simp only [pending,z,e]
  cases h : resolve ps out rs d <;> cases k : resolve qs alt ss d <;> grind

def scalar (rs : Readers.Reads) := rs.map (fun r => (false,r))
def classify (ps out : Parts) (rs : Readers.Reads) (d : Option T) :=
  resolve ps out (scalar rs) d

theorem scalarOnly (rs t) :
    classify [] [] rs none = .fixed t ↔ rs.min? = some t := by
  simp [classify,fixed,emptyEvidence,scalar,meets,List.min?_eq_some_iff,fits,Friendly.view]
  intro _; rfl

-- Every established source retains its former successful answers,
-- including the requirement to check all readers.
theorem stable (ps out rs d t) (h : ¬emptyEvidence ps out d) :
    classify ps out rs d = .fixed t ↔ Closing.classify ps out rs d = .fixed t := by
  rw [classify,fixed,ite_eq_right h,Closing.decided,Closing.comparison,Closing.comparison]
  simp only [Readers.success,Readers.safe,meets,scalar,List.mem_map]
  simp; grind

-- Only a wholly unconstrained position can still take the peer's type.
def beside (rs : Readers.Reads) (peer : T) :=
  match classify [] [] rs none with
  | .pending _ => some peer
  | .fixed t => joinAt true t peer
  | .reject => none
#guard classify [] [] [1] none == .fixed 1
#guard classify [] [] [] none == .pending []
#guard beside [1] 3 == some 3
#guard beside [1] 0 == some 1
#guard beside [3] 2 == none
#guard beside [] 3 == some 3
#guard classify [] [] [3] (some 2) == .fixed 2
#guard classify [] (literal 0) [3] none == .fixed 0
#guard classify [] [] [3,1,2] none == .fixed 1
#guard resolve [] [] [(true,2),(true,3)] none == .reject
#guard resolve [] [] [(true,2),(true,3),(true,1)] none == .fixed 1
#guard resolve [] [] [(false,3),(true,2)] none == .fixed 2
#guard resolve [] [] [(true,3),(false,2)] none == .reject
#guard classify (literal 1) (literal 3) [3] none == .reject
#guard classify [] (literal 1) [1] (some 3) == .reject
end FinalCalls
end CallStudy
